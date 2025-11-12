import z from "zod";

// Navigation step schema
const navigationStepSchema = z.object({
  ID: z.string(),
  Name: z.string(),
  Description: z.string(),
  slug: z.string(),
  step_order: z.number(),
  params: z.record(z.string(), z.any()).optional(),
  selector: z.string(),
  action: z.enum(["CLICK", "INPUT", "NAVIGATE", "WAIT", "SCROLL", "SCRAPE", "HOVER", "CAPTCHA", "NAVIGATE", "SELECT", "ERROR_HANDLE"]),
  value: z.string(),
  captcha_selector: z.string().optional(),
  prompt: z.string().optional(),
  output_directory: z.string().optional(),
  wait_for: z.string().optional(),
  wait_time: z.number().optional(),
  XPosition: z.number(),
  YPosition: z.number(),
  IsInitial: z.boolean(),
  IsFinal: z.boolean(),
  selector_type: z.enum(["CLASS", "ID", "XPATH"]),
  scrape_type: z.enum(["TABLE", "INNER_TEXT", "DOWNLOAD", "SCREENSHOT"]).optional(),

});

// Output configuration schema
const outputConfigSchema = z.object({
  ID: z.string(),
  directory: z.string(),
  file_prefix: z.string(),
  include_time: z.boolean(),
  extension: z.string(),
});

// Flow schemadocker exec chromium curl http://127.0.0.1:9222/json/version
const flowSchema = z.object({
  ID: z.string(),
  from_Step_id: z.string().uuid(),
  to_Step_id: z.string().uuid(),
});

// Main RPA schema
const rpaSchema = z.object({
  ID: z.string(),
  Name: z.string().min(1, "RPA name cannot be empty"),
  Description: z.string().min(1, "RPA description cannot be empty"),
  Slug: z.string().min(1, "RPA slug cannot be empty"),
  output_config: outputConfigSchema.optional(),
  navigation: z.array(navigationStepSchema).min(1, "At least one navigation step is required"),
  flows: z.array(flowSchema).optional(),
  start_url: z.string().url("Must be a valid URL"),
  headless: z.boolean(),
  auth_type: z.string(),
  flow_control: z.string(),
  pagination: z.boolean(),
  retrieval_type: z.string(),
  cron: z.boolean(),
});

const executeRpaSchema = z.object({
  rpa: rpaSchema.describe("RPA configuration object"),
  request_id: z.uuid().optional().describe("Auto-generated unique request ID"),
}).describe("Execute RPA request payload");

// Type exports using z.infer
export type ExecuteRpaDto = z.infer<typeof executeRpaSchema>;

export type rpa = z.infer<typeof rpaSchema>;

export {
  executeRpaSchema,
  rpaSchema,
  navigationStepSchema,
  outputConfigSchema,
  flowSchema,
};
