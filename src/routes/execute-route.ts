import { Router, type Request, type Response } from "express";
import { executeRPA } from "../controllers/execute-controller.js";

const executeRoute: Router = Router();

executeRoute.post("/:rpa_id", executeRPA);

export default executeRoute;
