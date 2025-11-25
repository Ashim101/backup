import z from "zod";

// Navigation step schema

const loopCofigSchema = z.object({
  ID: z.string().optional(),
  loop_type: z.enum(["CUSTOM", "SELECTOR", "DATE_RANGE", "EXPRESSION"]),
  from_id: z.string(),
  to_id: z.string(),
  loop_type_selector: z.string().nullable().optional(),
  loop_type_custom: z.array(z.string()).nullable().optional(),
  loop_type_date_range: z.object({
    startDate: z.string(), // ISO date or "today", "today-30d"
    endDate: z.string(),   // ISO date or "today"
    increment: z.number().default(1),
    incrementUnit: z.enum(["days", "months", "years"]).default("days"),
    format: z.string().default("YYYY-MM-DD"), // Output format for the loop value
    fromDateSelector: z.string().optional(), // Selector for "From Date" input
    toDateSelector: z.string().optional()    // Selector for "To Date" input
  }).nullable().optional(),
  loop_expression: z.string().nullable().optional(),

  // from_step: z.string().optional(),
  // to_step: z.string().optional(),

});
const scrape_config_schema = z.object({
  ID: z.string().optional(),
  date_wise_folder: z.boolean().optional(),
  rename_file_selector: z.string().optional().nullable()
})
const navigationStepSchema = z.object({
  ID: z.string(),
  Name: z.string(),
  Description: z.string().nullable().optional(),
  slug: z.string(),
  step_order: z.number(),
  params: z.record(z.string(), z.any()).optional(),
  selector: z.string(),
  action: z.enum(["CLICK", "INPUT", "NAVIGATE", "WAIT", "SCROLL", "SCRAPE", "HOVER", "CAPTCHA", "NAVIGATE", "SELECT", "ERROR_HANDLE", "NEW_TAB", "CLOSE_TAB", "LOOP", "KEYBOARD_ENTER", "SFTP_UPLOAD"]),
  value: z.string(),
  captcha_selector: z.string().nullable().optional(),
  prompt: z.string().nullable().optional(),
  output_directory: z.string().nullable().optional(),
  wait_for: z.string().nullable().optional(),
  wait_time: z.number().nullable().optional(),
  iframe_selector: z.string().nullable().optional(), // Always XPATH
  XPosition: z.number(),
  YPosition: z.number(),
  IsInitial: z.boolean(),
  IsFinal: z.boolean(),
  script: z.string().nullable().optional(),
  selector_type: z.enum(["CLASS", "ID", "XPATH"]),
  scrape_type: z.enum(["TABLE", "INNER_TEXT", "DOWNLOAD", "SCREENSHOT"]).nullable().optional(),
  loop_config: loopCofigSchema.nullable().optional(),
  loop_id: z.string().nullable().optional(),
  rpa_id: z.string().optional(),
  Rpa: z.any().nullable().optional(),
  CreatedAt: z.string().optional(),
  UpdatedAt: z.string().optional(),
  DeletedAt: z.any().nullable().optional(),
  scrape_config: scrape_config_schema.optional().nullable(),
});

// Output configuration schema
const outputConfigSchema = z.object({
  ID: z.string(),
  directory: z.string(),
  file_prefix: z.string(),
  include_time: z.boolean(),
  extension: z.string(),
});

// Flow schema
const flowSchema = z.object({
  ID: z.string(),
  from_Step_id: z.uuid(),
  to_Step_id: z.uuid(),
  rpa_id: z.string().optional(),
  Rpa: z.any().nullable().optional(),
  from_Step: z.any().optional(),
  to_Step: z.any().optional(),
});

// Main RPA schema
const rpaSchema = z.object({
  ID: z.string(),
  Name: z.string().min(1, "RPA name cannot be empty"),
  Description: z.string().nullable().optional(),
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

// RPA params schema
const rpaParamsSchema = z.object({
  ID: z.string().optional(),
  CreatedAt: z.string().optional(),
  UpdatedAt: z.string().optional(),
  DeletedAt: z.any().nullable().optional(),
  rpa_id: z.string(),
  name: z.string().min(1, "Param name cannot be empty"),
  slug: z.string().min(1, "Param slug cannot be empty"),
  selector: z.string().min(1, "Param selector cannot be empty"),
  formatting: z.string().nullable().optional(),
});

const executeRpaSchema = z.object({
  rpa: rpaSchema.describe("RPA configuration object"),
  request_id: z.uuid().optional().describe("Auto-generated unique request ID"),
  rpa_params: z.array(rpaParamsSchema).optional().describe("Optional RPA parameters array"),
}).describe("Execute RPA request payload");

// Type exports using z.infer
export type ExecuteRpaDto = z.infer<typeof executeRpaSchema>;
export type RpaParams = z.infer<typeof rpaParamsSchema>;

export type rpa = z.infer<typeof rpaSchema>;
export type LOOP_CONFIG = z.infer<typeof loopCofigSchema>

export {
  executeRpaSchema,
  rpaSchema,
  rpaParamsSchema,
  navigationStepSchema,
  outputConfigSchema,
  flowSchema,
};
