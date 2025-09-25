import express from "express";
import Error from "./middleware/error.js";
import executeRoute from "./routes/execute-route.js";
const app = express();

const PORT = process.env.PORT || 3000;

// Middleware to parse JSON bodies
app.use(express.json());

app.use("/api/v1", executeRoute);
app.use(Error);

app.listen(PORT, () => {
    console.log(`listening on the port ${PORT}`)
});



