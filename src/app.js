import express from "express";
import accountRoutes from "./routes/account.routes.js";
import transferRoutes from "./routes/transfer.routes.js";

const app = express();

app.use(express.json());

app.use(express.static("public"));

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

app.use("/accounts", accountRoutes);
app.use("/transfers", transferRoutes);

export default app;