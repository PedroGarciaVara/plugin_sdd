export type SkillNode =
  | "enrichDraft"
  | "parse_spec"
  | "create_task_plan"
  | "implement"
  | "testing"
  | "create_documentation";

export type Operation = {
  node: SkillNode;
  goal: string;
  projectContext?: string;
  projectRoot?: string;
};
