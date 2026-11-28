import { Router } from "express";
import { z } from "zod";
import { Invoice, INVOICE_STATUSES } from "../models/Invoice";
import { Subscription } from "../models/Subscription";
import { logActivity } from "../models/Activity";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, validate } from "../middleware/validate";
import { AppError } from "../utils/errors";
import { streamInvoicePdf } from "../services/pdf";
import { resumeAfterPayment } from "../services/suspension";
import { dispatchWebhooks } from "../services/webhook";

export const invoicesRouter = Router();
invoicesRouter.use(requireAuth);

const listQuery = z.object({
  status: z.enum(INVOICE_STATUSES).optional(),
  clientId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  applicationId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** GET /api/v1/invoices */
invoicesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = listQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.clientId) filter.clientId = q.clientId;
    if (q.applicationId) filter.applicationId = q.applicationId;
    if (q.search) filter.number = new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    if (q.from || q.to) {
      filter.issueDate = {};
      if (q.from) (filter.issueDate as Record<string, unknown>).$gte = q.from;
      if (q.to) (filter.issueDate as Record<string, unknown>).$lte = q.to;
    }

    const [items, total, statusAgg] = await Promise.all([
      Invoice.find(filter)
        .populate("clientId", "businessName rucOrCedula")
        .populate("applicationId", "name")
        .sort({ issueDate: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      Invoice.countDocuments(filter),
      Invoice.aggregate([
        { $match: { ...filter, status: { $ne: "cancelled" } } },
        { $group: { _id: "$status", count: { $sum: 1 }, total: { $sum: "$total" } } },
      ]),
    ]);

    const summary: Record<string, { count: number; total: number }> = {};
    for (const row of statusAgg) summary[row._id] = { count: row.count, total: row.total };

    res.json({
      items,
      total,
      page: q.page,
      pages: Math.ceil(total / q.limit) || 1,
      summary,
    });
  })
);

/** GET /api/v1/invoices/:id */
invoicesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const invoice = await Invoice.findById(req.params.id)
      .populate("clientId")
      .populate("applicationId", "name webhookUrl")
      .populate("subscriptionId", "billingDay status startDate")
      .lean();
    if (!invoice) throw AppError.notFound("Invoice not found");
    res.json({ invoice });
  })
);

/** GET /api/v1/invoices/:id/pdf */
invoicesRouter.get(
  "/:id/pdf",
  asyncHandler(async (req, res) => {
    await streamInvoicePdf(req.params.id, res);
  })
);

const markPaidSchema = z.object({
  paymentDate: z.coerce.date().optional(),
  method: z.enum(["cash", "transfer", "card", "deposit", "other"]).optional(),
});

/** POST /api/v1/invoices/:id/mark-paid — also resumes a suspended subscription. */
invoicesRouter.post(
  "/:id/mark-paid",
  validate(markPaidSchema),
  asyncHandler(async (req, res) => {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) throw AppError.notFound("Invoice not found");
    if (invoice.status === "paid") throw AppError.conflict("Invoice already paid");
    if (invoice.status === "cancelled") throw AppError.conflict("Invoice was cancelled");

    invoice.status = "paid";
    invoice.paidAt = req.body.paymentDate ?? new Date();
    invoice.paymentMethod = req.body.method ?? "other";
    await invoice.save();

    await logActivity({
      type: "invoice.paid",
      clientId: invoice.clientId,
      applicationId: invoice.applicationId,
      userId: req.user!.id,
      message: `Invoice ${invoice.number} marked as paid`,
      metadata: { invoiceId: String(invoice._id), total: invoice.total },
    });

    await dispatchWebhooks(invoice.applicationId, "invoice.paid", {
      invoiceId: String(invoice._id),
      number: invoice.number,
      total: invoice.total,
      currency: invoice.currency,
      clientId: String(invoice.clientId),
    });

    // Payment clears grace/suspension.
    await resumeAfterPayment(invoice._id);

    const subscription = await Subscription.findOne({ openInvoiceId: invoice._id }).lean();
    res.json({ invoice, subscriptionResumed: Boolean(subscription) });
  })
);

/** POST /api/v1/invoices/:id/cancel */
invoicesRouter.post(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) throw AppError.notFound("Invoice not found");
    if (invoice.status === "paid") throw AppError.conflict("Paid invoices cannot be cancelled");

    invoice.status = "cancelled";
    await invoice.save();
    await logActivity({
      type: "invoice.cancelled",
      clientId: invoice.clientId,
      applicationId: invoice.applicationId,
      userId: req.user!.id,
      message: `Invoice ${invoice.number} cancelled`,
    });
    res.json({ invoice });
  })
);
