# Mending failures

How an agent keeps the job queue free of failures, unattended. The queue tries a failed job again by itself
([Trying again](../specs/009-generation/generation-queue.md#trying-again)), so a mended cause clears its jobs too.

1. `yarn workspace @studio/app failures` prints the open failures by cause, with the machines, the worker
   version that failed, the one that runs now and the last log lines. It only reads. "No open failures." ends the run here.
2. Take the group with the most jobs, or the latest. Look for an open pull request or a release under way that mends it
   already, in this repository and in [studio-worker](https://github.com/webbertakken/studio-worker). If there is one,
   see it through instead of starting another.
3. Find the cause in code: a job's error comes from the worker (`src/engine/`), an offer's from the studio
   (`apps/studio/src/modules/generation/server/WorkerConnections/`). When the error does not say why, mend that first:
   the next failure then does.
4. Mend it test-first, with a pull request, and merge it once its checks pass.
   - The studio deploys itself.
   - The worker releases itself, and every machine updates itself once it is idle.
5. A fault of one machine (a full disk, a driver) that no code can mend: say which machine, what is wrong and the one
   thing its owner must do.
6. A job that fails the same way on the mended version is a new cause: start at 1.

Never print or commit a job's words, and never mark a failure resolved to make the list shorter.
