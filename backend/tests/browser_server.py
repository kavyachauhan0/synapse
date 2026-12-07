"""Explicit isolated server used only by Playwright, never by deployment."""
import os
import asyncio

import uvicorn
from fastapi import BackgroundTasks

from backend.synapse.api import create_app
from backend.tests.doubles import make_runtime

if os.getenv("SYNAPSE_UI_ISOLATED") != "1":
    raise RuntimeError("This fixture is only for explicit isolated browser tests.")

runtime = make_runtime()
app = create_app(runtime)
server = None


@app.post("/__e2e_cleanup")
async def cleanup(background_tasks: BackgroundTasks):
    async def stop():
        await asyncio.sleep(.1)
        if server:
            server.should_exit = True
    background_tasks.add_task(stop)
    return {"cleaned": True}


if __name__ == "__main__":
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=5000, log_level="warning"))
    server.run()
