namespace {
constexpr int MaxInstructions = 128;
constexpr int End = -1;
constexpr int Complete = 0;
constexpr int BudgetExceeded = 1;
constexpr int Invalid = 2;
constexpr int MaxOpcode = 12;

struct Instruction {
  int opcode;
  int nextOrFalse;
  int whenTrue;
};

// The host owns this bounded workspace for one synchronous invocation. The
// module never holds scene, browser or file handles, or applies host effects.
struct Workspace {
  int executed;
  int pc;
  Instruction instructions[MaxInstructions];
};

static_assert(sizeof(int) == 4 && sizeof(Instruction) == 12);
static_assert(sizeof(Workspace) == (2 + MaxInstructions * 3) * sizeof(int));
Workspace workspace;

extern "C" __attribute__((import_module("chorono"), import_name("visit"))) int visit(int pc);

// Opcode values are stable across program versions. The VM only needs to know
// the control shape. The host interprets validated typed gameplay operands.
bool isBranch(int opcode) {
  return opcode == 2 || opcode == 5 || opcode == 10;
}

bool isTarget(int address, int instructionCount) {
  return address >= 0 && address < instructionCount;
}
} // namespace

/** Identify the fixed i32 workspace and visit interface. */
extern "C" __attribute__((export_name("abi"))) int abi() {
  return 2;
}

/** Return the address of the fixed workspace in this instance's linear memory. */
extern "C" __attribute__((export_name("workspace"))) void* workspaceAddress() {
  return &workspace;
}

/** Traverse one program entry with a strict instruction budget. The host sees
 * each instruction once before its branch selects a successor. A status of 0
 * permits commit, 1 is a budget stop, and 2 rejects the invocation. */
extern "C" __attribute__((export_name("run"))) int run(int count, int start, int budget) {
  workspace.executed = 0;
  workspace.pc = start;
  if (count < 1 || count > MaxInstructions || budget < 0 || !isTarget(start, count)) return Invalid;

  while (workspace.pc != End) {
    const int pc = workspace.pc;
    if (!isTarget(pc, count)) return Invalid;

    const Instruction instruction = workspace.instructions[pc];
    if (instruction.opcode < 1 || instruction.opcode > MaxOpcode) return Invalid;
    if (workspace.executed == budget) return BudgetExceeded;

    const bool branch = isBranch(instruction.opcode);
    workspace.executed++;
    const int result = visit(pc);
    if (result == 2) return Complete;
    if (result != 0 && !(branch && result == 1)) return Invalid;

    workspace.pc = result == 1 ? instruction.whenTrue : instruction.nextOrFalse;
  }
  return Complete;
}
