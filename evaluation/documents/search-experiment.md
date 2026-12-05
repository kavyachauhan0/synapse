# Search service experiment: fictional benchmark notes

This document contains invented measurements for testing a document assistant. These are not Synapse evaluation results.

## Experiment conditions

Both configurations processed the same 2,000 search requests using the same machine and dataset. Response caching was disabled for both runs. Measurements exclude application startup. The team repeated each configuration three times and reported the mean of those runs.

## Results

Configuration A used keyword search only. Its average response time was 2.4 seconds, and throughput was 75 requests per second. Its p95 response time was 4.8 seconds.

Configuration B used keyword search with a compact search index. Its average response time was 1.8 seconds, and throughput was 100 requests per second. Its p95 response time was 3.0 seconds.

## Interpretation

Lower response time is better for this experiment. Higher throughput is better. A p95 response time is the duration within which 95 percent of measured requests completed. It is not the average response time.

## Limits

This experiment measured speed only. It did not measure answer accuracy, ranking quality, or behavior on a different dataset. The team must not claim that Configuration B answers questions more accurately from these timings alone. CPU and memory consumption were not recorded.
