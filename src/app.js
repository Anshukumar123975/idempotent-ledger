import express from "express";
import accountRoutes from "./routes/account.routes.js";
import transferRoutes from "./routes/transfer.routes.js";
import webHookRoutes from "./routes/webHook.routes.js"
const app = express();

app.use(
    "/webhooks/gateway",
    express.raw({
        type: "application/json"
    })
);

app.use(express.json());
app.use(express.static("public"));

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

app.use("/accounts", accountRoutes);
app.use("/transfers", transferRoutes);
app.use("/webhooks", webHookRoutes);

export default app;