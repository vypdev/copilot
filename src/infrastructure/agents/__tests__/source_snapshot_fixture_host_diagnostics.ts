import { readFileSync } from 'node:fs';
import { cpus, freemem, totalmem } from 'node:os';

type Level = 'low' | 'mixed' | 'high' | 'unavailable';
type Availability = 'ample' | 'limited' | 'low' | 'unavailable';
type SwapOccupancy = 'none' | 'mostly-free' | 'occupied' | 'near-full' | 'unavailable';

export interface FixtureHostSample {
    cpuIdle: number | null;
    cpuTotal: number | null;
    memoryAvailableRatio: number | null;
    swapUsedRatio: number | null;
    ioSomeAvg10: number | null;
}

export interface FixtureHostSummary {
    cpuIdle: Level;
    memoryAvailable: Availability;
    swapOccupancy: SwapOccupancy;
    ioPressure: Level;
}

function linuxFile(path: string): string | null {
    if (process.platform !== 'linux') return null;
    try { return readFileSync(path, 'utf8'); } catch { return null; }
}

function meminfoValue(source: string | null, name: string): number | null {
    const value = source?.match(new RegExp(`^${name}:\\s+(\\d+)\\s+kB$`, 'm'))?.[1];
    return value === undefined ? null : Number(value);
}

/** Host-wide samples are deliberately coarse and never contain names, paths, or process data. */
export function sampleSourceSnapshotFixtureHost(): FixtureHostSample {
    let cpuIdle: number | null = null, cpuTotal: number | null = null;
    try {
        const times = cpus().map(cpu => cpu.times);
        if (times.length > 0) {
            cpuIdle = times.reduce((sum, time) => sum + time.idle, 0);
            cpuTotal = times.reduce((sum, time) => sum + time.user + time.nice + time.sys + time.idle + time.irq, 0);
        }
    } catch { /* Unsupported host sampling is reported as unavailable. */ }

    const meminfo = linuxFile('/proc/meminfo');
    const memTotal = meminfoValue(meminfo, 'MemTotal');
    const memAvailable = meminfoValue(meminfo, 'MemAvailable');
    const fallbackTotal = totalmem(), fallbackAvailable = freemem();
    const memoryAvailableRatio = memTotal && memAvailable !== null ? memAvailable / memTotal
        : fallbackTotal > 0 ? fallbackAvailable / fallbackTotal : null;
    const swapTotal = meminfoValue(meminfo, 'SwapTotal'), swapFree = meminfoValue(meminfo, 'SwapFree');
    const swapUsedRatio = swapTotal === 0 ? 0
        : swapTotal && swapFree !== null ? (swapTotal - swapFree) / swapTotal : null;
    const ioPressure = linuxFile('/proc/pressure/io');
    const ioValue = ioPressure?.match(/^some\s+avg10=(\d+(?:\.\d+)?)/m)?.[1];
    const ioSomeAvg10 = ioValue === undefined ? null : Number(ioValue);
    return { cpuIdle, cpuTotal, memoryAvailableRatio, swapUsedRatio, ioSomeAvg10 };
}

function validRatio(value: number | null): value is number {
    return value !== null && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** Categories describe the host during a fixture timeout; they cannot identify its cause. */
export function summarizeSourceSnapshotFixtureHost(before: FixtureHostSample, after: FixtureHostSample): FixtureHostSummary {
    const idleDelta = before.cpuIdle === null || after.cpuIdle === null ? null : after.cpuIdle - before.cpuIdle;
    const totalDelta = before.cpuTotal === null || after.cpuTotal === null ? null : after.cpuTotal - before.cpuTotal;
    const idleRatio = idleDelta !== null && totalDelta !== null && totalDelta > 0 ? idleDelta / totalDelta : null;
    const memory = after.memoryAvailableRatio;
    const swap = after.swapUsedRatio;
    const io = after.ioSomeAvg10;
    return {
        cpuIdle: !validRatio(idleRatio) ? 'unavailable' : idleRatio >= 0.75 ? 'high' : idleRatio >= 0.25 ? 'mixed' : 'low',
        memoryAvailable: !validRatio(memory) ? 'unavailable' : memory >= 0.25 ? 'ample' : memory >= 0.1 ? 'limited' : 'low',
        swapOccupancy: !validRatio(swap) ? 'unavailable' : swap === 0 ? 'none' : swap < 0.5 ? 'mostly-free'
            : swap < 0.9 ? 'occupied' : 'near-full',
        ioPressure: io === null || !Number.isFinite(io) || io < 0 || io > 100 ? 'unavailable'
            : io < 1 ? 'low' : io < 10 ? 'mixed' : 'high',
    };
}

export function formatSourceSnapshotFixtureHost(summary: FixtureHostSummary): string {
    return `host cpu-idle=${summary.cpuIdle}, memory-available=${summary.memoryAvailable}, `
        + `swap-occupancy=${summary.swapOccupancy}, io-pressure=${summary.ioPressure}`;
}
