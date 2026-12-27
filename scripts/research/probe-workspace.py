"""Isolated Linux PTY experiment. Uses a local fixed response, never a model account."""

import argparse
import fcntl
import http.server
import json
import os
import pathlib
import pty
import re
import shutil
import struct
import subprocess
import sys
import termios
import threading
import time

Path = pathlib.Path
repo = Path(__file__).resolve().parents[2]


def prepare(host, start, fallback):
    info = json.loads(
        subprocess.check_output(
            ["node", "scripts/prepare-tui-probe.mjs", host, "--mode=inline"], cwd=repo
        )
    )
    root = Path(info["root"])
    assert info["hostVersion"] == "0.22.0" and info["kernelVersion"] == "0.4.0-rc.1"
    assert root.name.startswith("skill-mcp-real-tui-") and root.is_dir()
    (root / "m0-fixture").touch()
    (root / "order").write_text(start)
    for label, project in [("A", root / "project"), ("B", root / "second")]:
        project.mkdir(exist_ok=True)
        subprocess.run(["git", "init", "-q", project], check=True)
        for folder, name in [
            (".dsh", label.lower()),
            (".dsh", "same"),
            (".agents", "agents-" + label.lower()),
        ]:
            skill = project / folder / "skills" / ("mzero-" + name)
            skill.mkdir(parents=True)
            (skill / "SKILL.md").write_text(
                f"---\nname: mzero-{name}\ndescription: MZERO-{label}-{name}\n---\nFixture\n"
            )
    if fallback:
        (root / "project/.dsh/skills/mzero-same/SKILL.md").unlink()
        global_skill = root / "dsh/skills/mzero-same"
        global_skill.mkdir(parents=True)
        (global_skill / "SKILL.md").write_text(
            "---\nname: mzero-same\ndescription: MZERO-G-same\n---\nFixture\n"
        )
    panel = root / "panel-copy"
    shutil.copytree(repo / "lib/types", panel / "lib/types")
    for f in ["package.json", "cordis.patch.yml", "dsh-plugin.json"]:
        shutil.copy2(repo / f, panel / f)
    (panel / "node_modules").symlink_to(repo / "node_modules")
    link = Path(info["profile"]) / "node_modules/dsh-tui-skill-mcp-panel"
    assert link.is_symlink() and link.resolve() == repo
    link.unlink()
    link.symlink_to(panel)
    shutil.copy2(
        repo / "scripts/research/workspace-observer.mjs",
        panel / "lib/types/observer.mjs",
    )
    for path, symbol, source, anchor, call in [
        (
            "index.js",
            "observe",
            "./observer.mjs",
            "function apply(ctx, config = {}) {",
            "observe(ctx);",
        ),
        (
            "ui/BackendScene.js",
            "sample",
            "../observer.mjs",
            "return function BackendScene(props) {",
            "props.React.useEffect(() => { void sample(props.channel, runtime) }, []);",
        ),
    ]:
        target = panel / "lib/types" / path
        text = target.read_text()
        assert text.count(anchor) == 1
        target.write_text(
            f"import {{ {symbol} }} from '{source}';\n"
            + text.replace(anchor, anchor + "\n" + call)
        )
    if start == "BA":
        launcher = root / "run.sh"
        launcher.write_text(
            launcher.read_text().replace(
                "cd '" + str(root / "project") + "'",
                "cd '" + str(root / "second") + "'",
            )
        )
    return root, info


def run(host, start, check_picker=False):
    groups = start == "groups"
    if groups:
        start = "AB"
    fallback = start == "fallback"
    start = "AB" if fallback else start
    root, info = prepare(host, start, fallback)
    if groups:
        for path, source in [
            (root / "project/.agents", "agents"),
            (root / "dsh", "global"),
        ]:
            bundle = path / "skills/mzero-same"
            bundle.mkdir(parents=True)
            (bundle / "SKILL.md").write_text(
                f"---\nname: mzero-same\ndescription: MZERO-A-{source}\n---\nFixture\n"
            )
        shutil.copy2(
            repo / "scripts/research/groups-observer.mjs",
            root / "panel-copy/lib/types/groups-observer.mjs",
        )
        (root / "m2-fixture").touch()
    requests = []

    class Local(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            content = [
                json.dumps(m.get("content"), ensure_ascii=False)
                for m in data.get("messages", [])
            ]
            body = "\n".join(content)
            # Ignore auxiliary calls (e.g. title generation). Later requests
            # include history, so only the first turn is evidence of injection.
            skills = sorted(set(re.findall(r"MZERO-[ABG]-[a-z-]+", body)))
            if skills and "M0 sample " in body:
                other = [
                    label
                    for label, folder in [("A", "project"), ("B", "second")]
                    if any(
                        "Other directories of this session:" in msg
                        and str(root / folder)
                        in msg.split("Other directories of this session:", 1)[1].split(
                            "]", 1
                        )[0]
                        for msg in content
                    )
                ]
                requests.append({"skills": skills, "other": other})
            block = {
                "id": "fixture",
                "object": "chat.completion.chunk",
                "created": 1,
                "model": "deepseek-v4-flash",
            }
            stream = "".join(
                "data: "
                + json.dumps(
                    dict(
                        block,
                        choices=[{"index": 0, "delta": delta, "finish_reason": stop}],
                    )
                )
                + "\n\n"
                for delta, stop in [
                    ({"role": "assistant", "content": "Fixture complete"}, None),
                    ({}, "stop"),
                ]
            )
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write((stream + "data: [DONE]\n\n").encode())

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Local)
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 116, 0, 0))

    def setup():
        os.setsid()
        fcntl.ioctl(0, termios.TIOCSCTTY, 0)

    env = {
        "PATH": os.environ["PATH"],
        "HOME": str(root / "user"),
        "M0_ROOT": str(root),
        "TERM": "xterm-256color",
        "DEEPSEEK_API_KEY": "local-fixture-only",
        "DEEPSEEK_BASE_URL": f"http://127.0.0.1:{server.server_port}",
    }
    proc = subprocess.Popen(
        [root / "run.sh"],
        stdin=slave,
        stdout=slave,
        stderr=slave,
        env=env,
        preexec_fn=setup,  # noqa: PLW1509 - single-threaded until the child starts
    )
    os.close(slave)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    screen = bytearray()

    def drain():
        try:
            while chunk := os.read(master, 65536):
                if check_picker or groups:
                    screen.extend(chunk)
                    del screen[:-262144]
        except OSError:
            pass

    threading.Thread(target=drain, daemon=True).start()

    def wait_for(test, name):
        for _ in range(180):
            if (root / "error").exists():
                raise RuntimeError((root / "error").read_text())
            if test():
                return
            if proc.poll() is not None:
                break
            time.sleep(0.1)
        raise RuntimeError("Timeout: " + name)

    def send(msg):
        os.write(master, msg.encode())
        time.sleep(0.5)

    def inspect():
        (root / "sample").unlink(missing_ok=True)
        send("/skill-mcp")
        send("\r")
        wait_for(lambda: (root / "sample").exists(), "sample")
        time.sleep(0.6)
        row = json.loads((root / "sample").read_text())
        if groups and "groupProbe" in row:

            def frame():
                return (root / "render.txt").read_text().split("=== frame ")[-1]

            files = sorted(root.glob("**/mzero-same/SKILL.md"))
            assert len(files) == 4
            before = [path.read_bytes() for path in files]
            screen.clear()
            send("3")
            wait_for(
                lambda: "1 个成员 · 当前匹配 2 行".encode() in screen, "group count"
            )
            send("\x1b[F")
            for action in ["r", "d"]:
                screen.clear()
                send(action)
                wait_for(
                    lambda: "影响 2 个项目及全局".encode() in screen, "group impact"
                )
                send("\x1b")
            for key in ["1", "b", "j", "\r"]:
                send(key)
            wait_for(lambda: "list(2):" in frame(), "group filter")
            filtered = frame()
            for source in ["project/.dsh", "project/.agents"]:
                assert f"mzero-same [{source}" in filtered
            assert (
                sum(
                    "A fixture" in line and "groups=" in line
                    for line in filtered.splitlines()
                )
                == 2
            )
            screen.clear()
            send("j")
            send("g")
            wait_for(
                lambda: "同作用域同名项同步".encode() in screen, "shared membership"
            )
            send("\r")
            wait_for(lambda: "list(0):" in frame(), "remove shared membership")
            assert [path.read_bytes() for path in files] == before
            send("x")
            screen.clear()
            for key in ["o", "j", "\r"]:
                send(key)
            wait_for(
                lambda: "只读浏览".encode() in screen and "◆Root B".encode() in screen,
                "preview group",
            )
            screen.clear()
            for key in ["\x1b", "j", "\r"]:
                send(key)
            wait_for(lambda: "共用项目根".encode() in screen, "shared project root")
            send("\x1b")
            send("\x1b")
            row["groupProbe"]["keyboard"] = {
                "previewGroupAndSharedRoot": True,
                "storedMembers": 1,
                "impactOnRenameAndDelete": True,
                "sharedMembershipNotice": True,
                "filteredRows": 2,
                "afterRemoval": 0,
            }
        if check_picker:
            # One registered workspace. The first non-session directory follows
            # the session row, even after the default main directory changes.
            screen.clear()
            send("o")
            resources = row["resources"]
            role = (
                "不在默认目录中"
                if row["cwd"] not in resources
                else "主目录"
                if resources[0] == row["cwd"]
                else "附加目录"
            )
            wait_for(lambda: role.encode() in screen, "session directory role")
            row["pickerRole"] = role
            others = [item for item in resources if item != row["cwd"]]
            if others:
                wait_for(lambda: "只读".encode() in screen, "preview action")
                screen.clear()
                send("j")
                send("\r")
                marker = ("mzero-" + others[0].lower()).encode()
                wait_for(
                    lambda: marker in screen and "只读浏览".encode() in screen,
                    "project list",
                )
                send("\r")
                wait_for(lambda: "未确认当前会话加载".encode() in screen, "disk status")
                row["previewed"] = others[0]
                send("\x1b")
                send("\x1b")
            send("\x1b")
        send("q")
        return row

    try:
        label = start[0]
        lower = label.lower()
        expected = sorted(
            [
                f"MZERO-{label}-{lower}",
                f"MZERO-{label}-agents-{lower}",
                "MZERO-G-same" if fallback else f"MZERO-{label}-same",
            ]
        )

        def check(order, stage):
            row = inspect()
            assert row["backend"] == "dsh" and row["sessionUnchanged"], row
            assert row["sessionWorkspace"] and row["registryIdMatched"], row
            assert row["listed"] == [order[0]] and row["resources"] == list(order), row
            assert row["cwd"] == row["agentCwd"] == label, row
            assert row["agentCatalog"] == expected, row
            assert row["recorded"] == ("none" if stage == "initial" else "match"), row
            return row

        wait_for(lambda: (root / "ready").exists(), "registry")
        time.sleep(4)
        result = {
            key: info[key] for key in ["hostVersion", "kernelVersion", "nodeVersion"]
        }
        result["initial"] = check(start, "initial")
        result["turns"] = []
        for order in (
            [start, "BA", "B", "A"]
            if start == "AB" and not fallback and not groups
            else [start]
        ):
            (root / "order.tmp").write_text(order)
            (root / "order.tmp").replace(root / "order")
            wait_for(
                lambda order=order: json.loads((root / "ready").read_text()) == order,
                "environment",
            )
            n = len(requests)
            send("M0 sample " + order)
            send("\r")
            wait_for(lambda n=n: len(requests) > n, "request")
            time.sleep(1.5)
            result["turns"].append(check(order, "turn"))
        assert requests[0] == {"skills": expected, "other": list(start[1:])}, requests[
            0
        ]
        if groups:
            assert result["turns"][0]["groupProbe"]["unchangedFiles"]
        result["firstRequest"] = requests[0]
        return result
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        server.shutdown()
        server.server_close()
        os.close(master)
        if (root / "m0-fixture").is_file():
            shutil.rmtree(root)


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Run without -O to enable fixture assertions")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("case", choices=["A", "AB", "BA", "fallback", "groups"])
    parser.add_argument(
        "--check-picker",
        action="store_true",
        help="Verify M1 directory roles and read-only drill-down",
    )
    args = parser.parse_args()
    if args.case == "groups" and args.check_picker:
        parser.error(
            "groups registers additional workspaces, run separately from --check-picker"
        )
    print(json.dumps(run(args.host, args.case, args.check_picker), indent=2))
