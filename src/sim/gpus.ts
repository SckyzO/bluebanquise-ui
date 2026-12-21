// The GPUs of the simulated GPU nodes. Constants only, so that `metrics.ts`, the exporters and the
// inventory share them without an import cycle.

/** The model of every GPU, as dcgm-exporter's `modelName` label writes it. */
export const GPU_MODEL = 'NVIDIA H100 80GB HBM3';

/** The PCI bus id of each GPU of a node. GPU 2 is on the bus of the scenario's Xid line. */
export const GPU_BUS_IDS: readonly string[] = [
  '00000000:41:00.0',
  '00000000:81:00.0',
  '00000000:C1:00.0',
  '00000000:E1:00.0',
];

/** The memory each GPU reports, in bytes: the "80GB" of its model. */
export const GPU_MEMORY_BYTES = 80e9;
