import express from "express";
import Error from "./middleware/error.js";
import executeRoute from "./routes/execute-route.js";
import cors from "cors";
import logger from "./utils/logger.js";
const app = express();

const PORT = process.env.PORT || 3000;


// Middleware to parse JSON bodies
app.use(express.json());
app.use(cors())

// app.use("/", (req, res) => {
//     console.log("Health check endpoint hit");
//     res.status(200).send("Server is healthy");
// });
app.use("/api/v1", executeRoute);
app.use("/health", (req, res) => {
    res.status(200).send("Server is healthy");
});
app.use(Error);


app.listen(PORT, () => {
    logger.info(`Server is running on port ${PORT}`);
});



