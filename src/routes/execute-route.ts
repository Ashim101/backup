import { Router, type Request, type Response } from "express";
import { executeRPA } from "../controllers/execute-controller.js";
import { validate } from "../middleware/validation.js";
import { executeRpaSchema } from "../dto/execute-rpa-dto.js";


const executeRoute: Router = Router();

executeRoute.post("/rpa/:id/execute", validate(executeRpaSchema), executeRPA);

export default executeRoute;
