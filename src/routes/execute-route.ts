import { Router, type Request, type Response } from "express";
import { executeRPA } from "../controllers/execute-controller.js";

const executeRoute: Router = Router();

executeRoute.post("/execute", executeRPA);

export default executeRoute;
