import "dotenv/config";
import crypto from "node:crypto";

test("generates webhook signature with shared secret", () => {
    const payload = JSON.stringify({
        event: "payment.succeeded",
        gatewayPaymentId: "pay_123",
        amount: 500000
    });

    const signature = crypto
        .createHmac("sha256", process.env.WEBHOOK_SECRET)
        .update(payload)
        .digest("hex");

    expect(signature).toMatch(/^[0-9a-f]{64}$/);
});
