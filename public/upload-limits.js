export const MiB = 1024 ** 2;
export const defaultVideoMiB = 20;
export const maxVideoMiB = 32;
export const batchMiB = videoMiB => Math.max(24, videoMiB);
