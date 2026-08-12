import {Router} from "express";
import { createAccount, getAccount, getAccountBalance } from "../services/account.service.js";

const router = Router();

router.post("/", createAccount);
router.get("/:id", getAccount);
router.get("/:id/balance", getAccountBalance);

export default router;