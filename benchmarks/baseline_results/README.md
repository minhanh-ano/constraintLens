# CP-SAT against greedy baselines

```bash
uv run --locked python benchmarks/run_baselines.py --repetitions 10 --time-limit 2
```

- **Instances:** the generator of `run_benchmarks.py`, 10 seeds per size (10/3, 20/5, 50/5, 100/10), each solved as an initial schedule and as a reschedule: 80 paired cases. The first three seeds of every size are the instances stored in `../results/instances`. The data is synthetic.
- **FIFO:** when a member is free, start the task that became ready first.
- **Longest path:** when a member is free, start the ready task followed by the longest dependency path.
- **CP-SAT:** the product solver, one worker, fixed seed, 2-second limit.
- **Checks:** task set, durations, precedence, no overlap per member and the replanning boundary are re-checked for every schedule, whichever method produced it.
- **Reading the numbers:** `working_days` counts from the first schedulable day. `lower_bound_days` can be below the true optimum. A greedy rule can match CP-SAT but cannot beat an `OPTIMAL` result. CP-SAT time includes building the model and validating the input, greedy time does not; `FEASIBLE` results at the time limit can vary between machines.

`runs.csv` has one row per method and case, `summary.json` the aggregates and the machine used. This run is separate from the Milestone 2 comparison (65 scenarios), whose raw data is not in the repository.
