import { Router } from "express";
import { simulateOrderPayment } from "../payments/payment.controller";
import { placeOrder, reviewOrder } from "./order.controller";

const router = Router();

router.post("/preview", reviewOrder);
router.post("/:orderId/payments/simulate", simulateOrderPayment);
router.post("/", placeOrder);

export default router;
