// OpenCode Go models are selected as "opencode-go/<model>", and its usage source
// reports under this id so the pill can find it in the host usage list.
export const OPENCODE_GO_SOURCE_ID = "opencode-go";
export const OPENCODE_GO_MODEL_PREFIX = "opencode-go/";

export function isOpenCodeGoModel(model: string | null | undefined) {
  return model?.startsWith(OPENCODE_GO_MODEL_PREFIX) === true;
}
