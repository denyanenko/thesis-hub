import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/app-config.service.js';
import type { DrizzleDB } from './database.module.js';
import {
  DatabaseMaintenanceService,
  MAINTENANCE_CLEANUP_INTERVAL_MS,
  MAINTENANCE_INITIAL_DELAY_MS,
} from './database-maintenance.service.js';

function createMockConfig(nodeEnv: string): AppConfigService {
  return {
    get: vi.fn((key: string) => (key === 'NODE_ENV' ? nodeEnv : undefined)),
  } as unknown as AppConfigService;
}

describe('DatabaseMaintenanceService', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('acquires advisory lock and executes both cleanup procedures', async () => {
    const txExecute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ acquired: true }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const db = {
      transaction: vi.fn(
        async (cb: (tx: { execute: typeof txExecute }) => Promise<unknown>) =>
          cb({ execute: txExecute }),
      ),
    } as unknown as DrizzleDB;

    const service = new DatabaseMaintenanceService(
      db,
      createMockConfig('development'),
    );

    const executed = await service.runCleanup();

    expect(executed).toBe(true);
    expect(txExecute).toHaveBeenCalledTimes(3);
  });

  it('skips cleanup when another instance already holds the advisory lock', async () => {
    const txExecute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ acquired: false }] });

    const db = {
      transaction: vi.fn(
        async (cb: (tx: { execute: typeof txExecute }) => Promise<unknown>) =>
          cb({ execute: txExecute }),
      ),
    } as unknown as DrizzleDB;

    const service = new DatabaseMaintenanceService(
      db,
      createMockConfig('production'),
    );

    const executed = await service.runCleanup();

    expect(executed).toBe(false);
    expect(txExecute).toHaveBeenCalledTimes(1);
  });

  it('prevents overlapping local runs', async () => {
    let releaseFirst!: () => void;
    const firstDone = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const txExecute = vi.fn().mockImplementation(async () => {
      await firstDone;
      return { rows: [{ acquired: true }] };
    });

    const db = {
      transaction: vi.fn(
        async (cb: (tx: { execute: typeof txExecute }) => Promise<unknown>) =>
          cb({ execute: txExecute }),
      ),
    } as unknown as DrizzleDB;

    const service = new DatabaseMaintenanceService(
      db,
      createMockConfig('production'),
    );

    const firstRun = service.runCleanup();
    const overlappingRun = await service.runCleanup();

    expect(overlappingRun).toBe(false);

    releaseFirst();
    expect(await firstRun).toBe(true);
  });

  it('catches database errors and returns false without throwing', async () => {
    const db = {
      transaction: vi.fn().mockRejectedValue(new Error('connection lost')),
    } as unknown as DrizzleDB;

    const service = new DatabaseMaintenanceService(
      db,
      createMockConfig('production'),
    );

    await expect(service.runCleanup()).resolves.toBe(false);
  });

  it('does not schedule background timers in test environment', () => {
    vi.useFakeTimers();
    const db = { transaction: vi.fn() } as unknown as DrizzleDB;
    const service = new DatabaseMaintenanceService(db, createMockConfig('test'));
    const runSpy = vi.spyOn(service, 'runCleanup').mockResolvedValue(true);

    service.onModuleInit();
    vi.advanceTimersByTime(MAINTENANCE_CLEANUP_INTERVAL_MS * 2);

    expect(runSpy).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it('schedules initial delayed run and daily interval outside test environment', () => {
    vi.useFakeTimers();
    const db = { transaction: vi.fn() } as unknown as DrizzleDB;
    const service = new DatabaseMaintenanceService(
      db,
      createMockConfig('production'),
    );
    const runSpy = vi.spyOn(service, 'runCleanup').mockResolvedValue(true);

    service.onModuleInit();

    vi.advanceTimersByTime(MAINTENANCE_INITIAL_DELAY_MS - 1);
    expect(runSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(runSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(MAINTENANCE_CLEANUP_INTERVAL_MS);
    expect(runSpy).toHaveBeenCalledTimes(2);

    service.onModuleDestroy();
    vi.advanceTimersByTime(MAINTENANCE_CLEANUP_INTERVAL_MS * 2);
    expect(runSpy).toHaveBeenCalledTimes(2);
  });
});
