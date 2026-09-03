export type AutomationCondition = {
  field: string;
  op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "exists";
  value?: unknown;
};

export type AutomationAction = {
  type:
    | "send_sms"
    | "send_email"
    | "create_task"
    | "assign_employee"
    | "move_pipeline"
    | "update_status"
    | "generate_invoice"
    | "generate_warranty"
    | "request_payment"
    | "notify_employee"
    | "notify_manager"
    | "add_tag"
    | "add_note"
    | "start_automation"
    | "stop_automation";
  params?: Record<string, unknown>;
  delayMinutes?: number;
};

export type AutomationDefinition = {
  conditions?: AutomationCondition[];
  steps: AutomationAction[];
};

export type AutomationContext = Record<string, unknown>;

export function evalCondition(cond: AutomationCondition, ctx: AutomationContext) {
  const actual = ctx[cond.field];
  switch (cond.op) {
    case "eq":
      return actual === cond.value;
    case "neq":
      return actual !== cond.value;
    case "gt":
      return typeof actual === "number" && typeof cond.value === "number" && actual > cond.value;
    case "gte":
      return typeof actual === "number" && typeof cond.value === "number" && actual >= cond.value;
    case "lt":
      return typeof actual === "number" && typeof cond.value === "number" && actual < cond.value;
    case "lte":
      return typeof actual === "number" && typeof cond.value === "number" && actual <= cond.value;
    case "in":
      return Array.isArray(cond.value) && cond.value.includes(actual);
    case "exists":
      return actual !== undefined && actual !== null && actual !== "";
    default:
      return false;
  }
}

export function evalConditions(conditions: AutomationCondition[] | undefined, ctx: AutomationContext) {
  if (!conditions || conditions.length === 0) return true;
  return conditions.every((c) => evalCondition(c, ctx));
}

export function interpolate(template: string, ctx: AutomationContext) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = ctx[key];
    return value === undefined || value === null ? "" : String(value);
  });
}
