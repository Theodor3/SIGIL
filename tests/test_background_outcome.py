"""Run only the actual background function with inert Python dependencies."""
import ast
import asyncio
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, MagicMock, Mock


def isolated_job():
    # Loading the whole routes module would instantiate application settings.
    source = Path(__file__).resolve().parents[1] / "api" / "routes" / "pipeline.py"
    tree = ast.parse(source.read_text(encoding="utf-8"))
    job, = [node for node in tree.body if isinstance(node, ast.AsyncFunctionDef)
            and node.name == "_run_pipeline_bg"]
    scope = dict(_pipeline_running=True, async_session=MagicMock(), cache=Mock(),
                 run_pipeline=AsyncMock(return_value={"status": "completed"}), print=Mock())
    exec(compile(ast.Module([job], type_ignores=[]), str(source), "exec"), scope)
    return scope


class BackgroundOutcome(unittest.TestCase):
    def test_confirmed_completion(self):
        env = isolated_job()
        self.assertIs(asyncio.run(env["_run_pipeline_bg"]()), True)
        session = env["async_session"].return_value
        env["run_pipeline"].assert_awaited_once_with(session.__aenter__.return_value)
        env["cache"].clear.assert_called_once_with()
        session.__aexit__.assert_awaited_once()
        self.assertIs(env["_pipeline_running"], False)

    def test_failed_provider_is_not_completion(self):
        env = isolated_job()
        env["run_pipeline"].side_effect = RuntimeError("private response")
        self.assertIs(asyncio.run(env["_run_pipeline_bg"]()), False)
        self.assertIs(env["_pipeline_running"], False)
        env["cache"].clear.assert_not_called()
        env["async_session"].return_value.__aexit__.assert_awaited_once()
        self.assertNotIn("private response", str(env["print"].call_args))

    def test_unconfirmed_results_fail_closed(self):
        for result in (None, {}, {"status": "failed"}, {"status": "running"}, True):
            with self.subTest(result=result):
                env = isolated_job()
                env["run_pipeline"].return_value = result
                self.assertIs(asyncio.run(env["_run_pipeline_bg"]()), False)
                env["cache"].clear.assert_not_called()
                self.assertIs(env["_pipeline_running"], False)

    def test_suppressed_failure_still_blocks_scheduler(self):
        env = isolated_job()
        env["run_pipeline"].side_effect = RuntimeError()
        env["async_session"].return_value.__aexit__.return_value = True
        self.assertIs(asyncio.run(env["_run_pipeline_bg"]()), False)
        self.assertIs(env["_pipeline_running"], False)

    def test_session_or_cache_failure_never_reports_success(self):
        for step in ("__aenter__", "__aexit__", "clear"):
            with self.subTest(step=step):
                env = isolated_job()
                target = env["cache"] if step == "clear" else env["async_session"].return_value
                getattr(target, step).side_effect = RuntimeError()
                self.assertIs(asyncio.run(env["_run_pipeline_bg"]()), False)
                self.assertIs(env["_pipeline_running"], False)

    def test_cancellation_propagates_and_releases_flag(self):
        env = isolated_job()
        env["run_pipeline"].side_effect = asyncio.CancelledError()
        with self.assertRaises(asyncio.CancelledError):
            asyncio.run(env["_run_pipeline_bg"]())
        env["cache"].clear.assert_not_called()
        self.assertIs(env["_pipeline_running"], False)
