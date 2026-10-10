/**
 * Item 4's in-process checkout layer (PLAN §2). The pure modules (`types`, `errors`, `pricing`, `ids`,
 * `payment`, `events`) are imported by their own paths where a bundle must stay DB-free (R-9); this
 * barrel also carries the DB-backed service.
 */
export * from './errors';
export * from './events';
export * from './ids';
export * from './payment';
export * from './pricing';
export * from './service';
export * from './types';
