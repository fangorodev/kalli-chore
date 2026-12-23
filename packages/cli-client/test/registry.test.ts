import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Command, CommandContext, CommandIO } from "../src/command.js";
import {
  CommandRegistry,
  EXIT_FAILURE,
  EXIT_SUCCESS,
  EXIT_USAGE,
} from "../src/registry.js";

interface TestIo {
  readonly io: CommandIO;
  readonly out: string[];
  readonly err: string[];
}

function createIo(): TestIo {
  const out: string[] = [];
  const err: string[] = [];

  return {
    io: {
      out: (message = "") => {
        out.push(message);
      },
      err: (message = "") => {
        err.push(message);
      },
    },
    out,
    err,
  };
}

function createCommand(
  name: string,
  run: Command["run"] = () => EXIT_SUCCESS,
  extra: Partial<Command> = {},
): Command {
  return {
    name,
    summary: `${name} summary`,
    usage: name,
    ...extra,
    run,
  };
}

function spyCommand(name: string): {
  command: Command;
  calls: CommandContext[];
} {
  const calls: CommandContext[] = [];
  const command = createCommand(name, (context) => {
    calls.push(context);
    return EXIT_SUCCESS;
  });

  return { command, calls };
}

describe("CommandRegistry", () => {
  it("registers commands, supports chaining, and lists them in order", () => {
    const registry = new CommandRegistry();
    const first = createCommand("first");
    const second = createCommand("second");

    assert.equal(registry.register(first), registry);
    assert.equal(registry.register(second), registry);
    assert.deepEqual(
      registry.list().map((command) => command.name),
      ["first", "second"],
    );
  });

  it("resolves aliases to the same command", () => {
    const registry = new CommandRegistry();
    const command = createCommand("download", undefined, { aliases: ["dl", "d"] });

    registry.register(command);

    assert.equal(registry.resolve("download"), command);
    assert.equal(registry.resolve("dl"), command);
    assert.equal(registry.resolve("d"), command);
    assert.equal(registry.resolve("missing"), undefined);
  });

  it("rejects duplicate command names and aliases", () => {
    const registry = new CommandRegistry();
    registry.register(createCommand("download", undefined, { aliases: ["dl"] }));

    assert.throws(() => registry.register(createCommand("download")), /Command name already registered: download/);
    assert.throws(() => registry.register(createCommand("dl")), /Command name already registered: dl/);
    assert.throws(
      () => registry.register(createCommand("other", undefined, { aliases: ["download"] })),
      /Command name already registered: download/,
    );
  });

  it("reports unknown commands with a usage exit code", async () => {
    const registry = new CommandRegistry().register(createCommand("help"));
    const { io, out, err } = createIo();

    assert.equal(await registry.run(["nope"], io), EXIT_USAGE);
    assert.deepEqual(out, []);
    assert.deepEqual(err, [
      "Unknown command: nope",
      "Run 'kallichore help' to see available commands.",
    ]);
  });

  it("dispatches top-level help and version flags", async () => {
    const help = spyCommand("help");
    const version = spyCommand("version");
    const registry = new CommandRegistry().register(help.command, version.command);

    for (const argv of [[], ["--help"], ["-h"]]) {
      const { io } = createIo();
      assert.equal(await registry.run(argv, io), EXIT_SUCCESS);
    }

    assert.equal(help.calls.length, 3);
    for (const call of help.calls) {
      assert.deepEqual(call.args, []);
    }

    for (const argv of [["--version"], ["-v"]]) {
      const { io } = createIo();
      assert.equal(await registry.run(argv, io), EXIT_SUCCESS);
    }

    assert.equal(version.calls.length, 2);
    for (const call of version.calls) {
      assert.deepEqual(call.args, []);
    }
  });

  it("reports unregistered built-in commands as failures", async () => {
    const registry = new CommandRegistry();

    const helpIo = createIo();
    assert.equal(await registry.run([], helpIo.io), EXIT_FAILURE);
    assert.deepEqual(helpIo.err, ["Command is not registered: help"]);

    const versionIo = createIo();
    assert.equal(await registry.run(["--version"], versionIo.io), EXIT_FAILURE);
    assert.deepEqual(versionIo.err, ["Command is not registered: version"]);
  });

  it("intercepts --help for leaf commands", async () => {
    const help = spyCommand("help");
    const leaf = spyCommand("leaf");
    const registry = new CommandRegistry().register(help.command, leaf.command);

    for (const argv of [["leaf", "--help"], ["leaf", "arg", "-h"]]) {
      const { io } = createIo();
      assert.equal(await registry.run(argv, io), EXIT_SUCCESS);
    }

    assert.equal(leaf.calls.length, 0);
    assert.deepEqual(
      help.calls.map((call) => call.args),
      [["leaf"], ["leaf"]],
    );
  });

  it("forwards --help to grouped commands", async () => {
    const help = spyCommand("help");
    const grouped = spyCommand("media");
    const registry = new CommandRegistry().register(
      help.command,
      {
        ...grouped.command,
        subcommands: [
          { name: "do", summary: "Do something.", usage: "do [options]" },
        ],
      },
    );

    const { io } = createIo();
    assert.equal(await registry.run(["media", "do", "--help"], io), EXIT_SUCCESS);
    assert.equal(help.calls.length, 0);
    assert.deepEqual(grouped.calls.map((call) => call.args), [["do", "--help"]]);
  });

  it("runs aliases with the remaining arguments", async () => {
    const leaf = spyCommand("leaf");
    const registry = new CommandRegistry().register({
      ...leaf.command,
      aliases: ["l"],
    });
    const { io } = createIo();

    assert.equal(await registry.run(["l", "a", "b"], io), EXIT_SUCCESS);
    assert.deepEqual(leaf.calls.map((call) => call.args), [["a", "b"]]);
  });

  it("passes every registered command to the active command", async () => {
    const leaf = spyCommand("leaf");
    const registry = new CommandRegistry().register(
      createCommand("help"),
      leaf.command,
      createCommand("version"),
    );
    const { io } = createIo();

    await registry.run(["leaf", "x"], io);

    const [call] = leaf.calls;
    assert.ok(call !== undefined);
    assert.deepEqual(
      call.commands.map((command) => command.name),
      ["help", "leaf", "version"],
    );
  });

  it("propagates synchronous and asynchronous exit codes", async () => {
    const registry = new CommandRegistry().register(
      createCommand("seven", () => 7),
      createCommand("async", async () => 3),
    );

    assert.equal(await registry.run(["seven"], createIo().io), 7);
    assert.equal(await registry.run(["async"], createIo().io), 3);
  });

  it("catches thrown errors and reports them as failures", async () => {
    const registry = new CommandRegistry().register(
      createCommand("boom", () => {
        throw new Error("kaboom");
      }),
      createCommand("string", () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw "plain failure";
      }),
    );

    const errorIo = createIo();
    assert.equal(await registry.run(["boom"], errorIo.io), EXIT_FAILURE);
    assert.deepEqual(errorIo.err, ["Command 'boom' failed: kaboom"]);

    const stringIo = createIo();
    assert.equal(await registry.run(["string"], stringIo.io), EXIT_FAILURE);
    assert.deepEqual(stringIo.err, ["Command 'string' failed: plain failure"]);
  });
});
