import type { CreateState, EditState, Increment, ScopeAnalysis } from "./types.js";

export type IncrementPanelState = {
  increments: Increment[];
  open: boolean;
  loading: boolean;
  error: string;
  showClosed: boolean;
  creating: CreateState | null;
  edit: EditState | null;
  saving: boolean;
  enriching: string | null;
  historyId: string | null;
  history: Increment[];
  confirmDismissId: string | null;
  scopeAnalysis: { id: string; revision: number; analysis: ScopeAnalysis } | null;
  analyzing: string | null;
};

export const initialIncrementPanelState: IncrementPanelState = {
  increments: [],
  open: true,
  loading: false,
  error: "",
  showClosed: false,
  creating: null,
  edit: null,
  saving: false,
  enriching: null,
  historyId: null,
  history: [],
  confirmDismissId: null,
  scopeAnalysis: null,
  analyzing: null,
};

export type IncrementPanelAction =
  | { type: "patch"; patch: Partial<IncrementPanelState> }
  | { type: "insert"; increment: Increment }
  | { type: "replace"; increment: Increment }
  | { type: "begin-create"; parentId: string | null }
  | { type: "update-create"; patch: Partial<CreateState> }
  | { type: "begin-edit"; increment: Increment }
  | { type: "update-edit"; patch: Partial<EditState> };

export function incrementPanelReducer(
  state: IncrementPanelState,
  action: IncrementPanelAction,
): IncrementPanelState {
  switch (action.type) {
    case "patch":
      return { ...state, ...action.patch };
    case "insert":
      return { ...state, increments: [action.increment, ...state.increments] };
    case "replace":
      return {
        ...state,
        increments: state.increments.map((item) =>
          item.id === action.increment.id ? action.increment : item
        ),
      };
    case "begin-create":
      return {
        ...state,
        creating: {
          parentId: action.parentId,
          title: "",
          text: "",
          criteria: "",
        },
      };
    case "update-create":
      return state.creating
        ? { ...state, creating: { ...state.creating, ...action.patch } }
        : state;
    case "begin-edit":
      return action.increment.status !== "draft"
        ? state
        : {
            ...state,
            edit: {
              id: action.increment.id,
              revision: action.increment.revision,
              title: action.increment.title,
              text: action.increment.text,
              criteria: action.increment.criteria,
            },
          };
    case "update-edit":
      return state.edit
        ? { ...state, edit: { ...state.edit, ...action.patch } }
        : state;
  }
}
