import { Router } from "express";
import { findCheckoutCustomer } from "./customer.controller";

const router = Router();

router.post("/customer", findCheckoutCustomer);

export default router;
