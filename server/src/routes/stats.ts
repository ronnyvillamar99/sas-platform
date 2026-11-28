import { Router } from "express";
import { z } from "zod";
import { Client } from "../models/Client";
import { Invoice } from "../models/Invoice";
import { Subscription } from "../models/Subscription";
import { Application, deriveHealth } from "../models/Application";
import { requireAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/validate";

export const statsRouter = Router();
statsRouter.use(requireAuth);

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** GET /api/v1/stats/dashboard */
statsRouter.get(
  "/dashboard",
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const startOfPrevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    const twelveMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

    const [
      paidThisMonthAgg,
      paidLastMonthAgg,
      paidThisYearAgg,
      revenueByMonth,
      clientCounts,
      subCounts,
      invoiceCounts,
      overdueAgg,
      newClientsThisMonth,
      apps,
      recentInvoices,
      recentActivity,
    ] = await Promise.all([
      Invoice.aggregate([
        { $match: { status: "paid", paidAt: { $gte: startOfMonth } } },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]),
      Invoice.aggregate([
        { $match: { status: "paid", paidAt: { $gte: startOfPrevMonth, $lt: startOfMonth } } },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]),
      Invoice.aggregate([
        { $match: { status: "paid", paidAt: { $gte: startOfYear } } },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]),
      Invoice.aggregate([
        { $match: { status: "paid", paidAt: { $gte: twelveMonthsAgo } } },
        {
          $group: {
            _id: { y: { $year: "$paidAt" }, m: { $month: "$paidAt" } },
            revenue: { $sum: "$total" },
          },
        },
        { $sort: { "_id.y": 1, "_id.m": 1 } },
      ]),
      Client.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Subscription.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Invoice.aggregate([
        { $match: { status: { $ne: "cancelled" } } },
        { $group: { _id: "$status", count: { $sum: 1 }, total: { $sum: "$total" } } },
      ]),
      Invoice.aggregate([
        { $match: { status: "overdue" } },
        { $group: { _id: null, total: { $sum: "$total" }, count: { $sum: 1 } } },
      ]),
      Client.countDocuments({ createdAt: { $gte: startOfMonth } }),
      Application.find().sort({ name: 1 }).lean(),
      Invoice.find({ status: { $ne: "cancelled" } })
        .sort({ createdAt: -1 })
        .limit(8)
        .populate("clientId", "businessName rucOrCedula")
        .lean(),
      (await import("../models/Activity")).Activity.find()
        .sort({ createdAt: -1 })
        .limit(12)
        .populate("clientId", "businessName")
        .populate("applicationId", "name")
        .lean(),
    ]);

    const thisMonth = paidThisMonthAgg[0]?.total ?? 0;
    const lastMonth = paidLastMonthAgg[0]?.total ?? 0;
    const growthPct = lastMonth > 0 ? ((thisMonth - lastMonth) / lastMonth) * 100 : 0;

    // MRR: sum of monthly-normalised price of every active subscription.
    const mrrAgg = await Subscription.aggregate([
      { $match: { status: { $in: ["active", "grace"] } } },
      { $lookup: { from: "plans", localField: "planId", foreignField: "_id", as: "plan" } },
      { $unwind: "$plan" },
      {
        $group: {
          _id: null,
          monthly: {
            $sum: {
              $switch: {
                branches: [
                  { case: { $eq: ["$plan.billingCycle", "monthly"] }, then: "$plan.price" },
                  { case: { $eq: ["$plan.billingCycle", "quarterly"] }, then: { $divide: ["$plan.price", 3] } },
                  { case: { $eq: ["$plan.billingCycle", "semiannual"] }, then: { $divide: ["$plan.price", 6] } },
                  { case: { $eq: ["$plan.billingCycle", "annual"] }, then: { $divide: ["$plan.price", 12] } },
                ],
                default: "$plan.price",
              },
            },
          },
        },
      },
    ]);

    const statusCount = (rows: Array<{ _id: string; count: number }>, key: string) =>
      rows.find((r) => r._id === key)?.count ?? 0;

    // Application monitoring with heartbeat health + 30-day uptime estimate.
    const nowMs = Date.now();
    const heartbeatWindow = 30 * 24 * 60 * 60 * 1000;
    const appStats = await Promise.all(
      apps.map(async (app) => {
        const [subRow, invRow] = await Promise.all([
          Subscription.aggregate([
            { $match: { applicationId: app._id, status: { $in: ["active", "grace"] } } },
            { $lookup: { from: "plans", localField: "planId", foreignField: "_id", as: "plan" } },
            { $unwind: "$plan" },
            { $group: { _id: null, count: { $sum: 1 }, mrr: { $sum: "$plan.price" } } },
          ]),
          Invoice.aggregate([
            { $match: { applicationId: app._id, status: "paid", paidAt: { $gte: new Date(nowMs - heartbeatWindow) } } },
            { $group: { _id: null, total: { $sum: "$total" } } },
          ]),
        ]);

        const last = app.lastHeartbeatAt ? new Date(app.lastHeartbeatAt).getTime() : null;
        // Uptime proxy: share of 5-min slots in the last 30 days with a heartbeat
        // newer than the slot. Falls back to 0 when the agent never reported.
        let uptimePct = 0;
        if (last) {
          const slots = Math.floor(heartbeatWindow / (5 * 60 * 1000));
          const healthySlots = Math.min(slots, Math.floor((nowMs - last) / (5 * 60 * 1000)) + 1);
          uptimePct = Math.max(0, Math.min(100, (healthySlots / slots) * 100));
        }

        return {
          id: String(app._id),
          name: app.name,
          status: app.status,
          lastHeartbeatAt: app.lastHeartbeatAt ?? null,
          agentVersion: app.agentVersion ?? null,
          health: deriveHealth(app.lastHeartbeatAt),
          activeSubscriptions: subRow[0]?.count ?? 0,
          mrr: Math.round((subRow[0]?.mrr ?? 0) * 100) / 100,
          revenue30d: Math.round((invRow[0]?.total ?? 0) * 100) / 100,
          uptimePct: Math.round(uptimePct * 10) / 10,
        };
      })
    );

    res.json({
      revenue: {
        thisMonth: Math.round(thisMonth * 100) / 100,
        lastMonth: Math.round(lastMonth * 100) / 100,
        thisYear: Math.round((paidThisYearAgg[0]?.total ?? 0) * 100) / 100,
        mrr: Math.round((mrrAgg[0]?.monthly ?? 0) * 100) / 100,
        growthPct: Math.round(growthPct * 10) / 10,
      },
      clients: {
        total: clientCounts.reduce((a, r) => a + r.count, 0),
        active: statusCount(clientCounts as never, "active"),
        newThisMonth: newClientsThisMonth,
      },
      subscriptions: {
        active: statusCount(subCounts as never, "active"),
        grace: statusCount(subCounts as never, "grace"),
        suspended: statusCount(subCounts as never, "suspended"),
        cancelled: statusCount(subCounts as never, "cancelled"),
      },
      invoices: {
        pending: statusCount(invoiceCounts as never, "pending"),
        paid: statusCount(invoiceCounts as never, "paid"),
        overdue: statusCount(invoiceCounts as never, "overdue"),
        overdueAmount: Math.round((overdueAgg[0]?.total ?? 0) * 100) / 100,
      },
      revenueByMonth: revenueByMonth.map((r) => ({
        month: `${r._id.y}-${String(r._id.m).padStart(2, "0")}`,
        revenue: Math.round(r.revenue * 100) / 100,
      })),
      applications: appStats,
      recentInvoices,
      recentActivity,
    });
  })
);

const revenueQuery = z.object({
  range: z.enum(["12m", "6m", "ytd"]).default("12m"),
});

/** GET /api/v1/stats/revenue?range=12m|6m|ytd */
statsRouter.get(
  "/revenue",
  asyncHandler(async (req, res) => {
    const { range } = revenueQuery.parse(req.query);
    const now = new Date();
    let from: Date;
    if (range === "ytd") from = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    else if (range === "6m") from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
    else from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

    const points = await Invoice.aggregate([
      { $match: { status: "paid", paidAt: { $gte: from } } },
      { $group: { _id: { y: { $year: "$paidAt" }, m: { $month: "$paidAt" } }, revenue: { $sum: "$total" } } },
      { $sort: { "_id.y": 1, "_id.m": 1 } },
    ]);

    res.json({
      range,
      points: points.map((p) => ({
        month: `${p._id.y}-${String(p._id.m).padStart(2, "0")}`,
        revenue: Math.round(p.revenue * 100) / 100,
      })),
    });
  })
);
