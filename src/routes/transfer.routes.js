import { Router } from "express";
import { createTransfer } from "../services/transfer.service.js";

const router = Router();

router.post("/", createTransfer);

export default router;