import { Router } from "express";
import { simulateOrderPayment } from "../payments/payment.controller";
import { simulateOrderRefund } from "../refunds/refund.controller";
import { getOrderDetails, getOrders, placeOrder, reviewOrder } from "./order.controller";

const router = Router();

router.post("/preview", reviewOrder);
router.post("/:orderId/payments/simulate", simulateOrderPayment);
router.post("/:orderId/refunds/simulate", simulateOrderRefund);
router.post("/", placeOrder);
router.get("/", getOrders);
router.get("/:id", getOrderDetails);

export default router;
