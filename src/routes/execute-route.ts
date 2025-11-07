import { Router, type Request, type Response } from "express";
import { executeRPA } from "../controllers/execute-controller";
import { validate } from "../middleware/validation";
import { executeRpaSchema } from "../dto/execute-rpa-dto";


const executeRoute: Router = Router();

executeRoute.post("/execute", validate(executeRpaSchema), executeRPA);

export default executeRoute;
