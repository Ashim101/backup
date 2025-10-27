import express from "express";
import Error from "./middleware/error.js";
import executeRoute from "./routes/execute-route.js";
import cors from "cors";
import logger from "./utils/logger.js";
import { close } from "./utils/cluster-manager.js";

const app = express();

const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cors());
app.use("/api/v1", executeRoute);
app.get("/health", (req, res) => res.status(200).send("OK"));
app.use(Error);

// Start server (cluster initializes on first task)
app.listen(PORT, () => {
    logger.info(`✅ Server running on port ${PORT}`);
});

// Graceful shutdown
process.on("SIGTERM", async () => {
    await close();
    process.exit(0);
});

process.on("SIGINT", async () => {
    await close();
    process.exit(0);
});



