// A private practice block for every visitor, so two judges never get in each other's way.
import { createSampleBlock } from '../db/sample-block.js';
import { createSession } from './auth.js';
import { transaction } from './db.js';

const SPEEDUP = 12;            // 2 minutes becomes 10 seconds
const SHOWN_ITEM = 'Iron';     // only the helpers on screen own one, so the visitor sees everyone who is asked

export async function createDemo(pool) {
  const { block, users, types } = await createSampleBlock(pool, { name: 'Demo Block', students: 40, speedup: SPEEDUP });
  // The sample block gives its club items to the second and third students, so they are helpers here.
  const [admin, helper1, helper2, borrower, helper3] = users;
  const helpers = [helper1, helper2, helper3];
  const typeId = types.find((t) => t.name === SHOWN_ITEM).id;

  return transaction(pool, async (db) => {
    await db.query('DELETE FROM items WHERE type_id = $1 AND owner_id = ANY($2)', [typeId, users.map((u) => u.id)]);
    for (const helper of helpers) await db.query('INSERT INTO items (type_id, owner_id) VALUES ($1, $2)', [typeId, helper.id]);
    const phone = async (user, role) => ({ name: user.name, role, token: await createSession(db, user.id, 1) });
    return {
      blockId: block.id, typeId, speedup: SPEEDUP, students: users.length,
      phones: [await phone(borrower, 'borrower'), ...await Promise.all(helpers.map((h) => phone(h, 'helper')))],
      admin: await phone(admin, 'admin'),
    };
  });
}
