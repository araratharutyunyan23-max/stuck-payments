// The two sets of tickets. The first one is what a visitor sees. The second one exists only here.

import type { ShopData } from '../server/db.ts';
import { demoRecords, type GatewayRecord } from '../server/gateway/data.ts';
import { demoShop } from '../server/seed.ts';
import type { EvalSummary } from '../shared/types.ts';
import { CASES, type EvalCase } from './cases.ts';
import { UNSEEN_CASES } from './unseen/cases.ts';
import { unseenRecords } from './unseen/demopay.ts';
import { unseenShop } from './unseen/shop.ts';

export type SetName = EvalSummary['set'];

export interface TicketSet {
  name: SetName;
  cases: readonly EvalCase[];
  ourSide(): ShopData;
  demoPay(): GatewayRecord[];
}

export const SETS: Record<SetName, TicketSet> = {
  known: { name: 'known', cases: CASES, ourSide: demoShop, demoPay: demoRecords },
  unseen: { name: 'unseen', cases: UNSEEN_CASES, ourSide: unseenShop, demoPay: unseenRecords },
};

export function setOf(ticketId: string): TicketSet {
  const found = Object.values(SETS).find(({ cases }) => cases.some((item) => item.ticketId === ticketId));
  if (!found) throw new Error(`There is no ticket ${ticketId}`);
  return found;
}
