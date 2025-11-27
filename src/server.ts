import dotenv from "dotenv";

// Load environment variables from .env file
dotenv.config();

import express from "express";
import Error from "./middleware/error";
import requestIdMiddleware from "./middleware/request-id";
import executeRoute from "./routes/execute-route";
import cors from "cors";
import logger from "./utils/logger";
import { close } from "./utils/cluster-manager";
import { startJobPolling } from "./services/job-polling";

const app = express();

const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cors());
app.use(requestIdMiddleware); // Add request_id to all requests
app.use("/api/v1", executeRoute);
app.get("/health", (req, res) => res.status(200).send("OK"));
app.use(Error);

// Start server (cluster initializes on first task)
app.listen(PORT, () => {
    logger.info(` Server running on port ${PORT}`);

    // Start job polling service
    startJobPolling();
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



