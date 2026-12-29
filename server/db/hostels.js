// The hostels in Manipal. Only women can choose the first list, and only men the others.
const WOMEN = [1, 2, 3, 4, 7, 8, 12, 13, 21, 22];
export const HOSTELS = Array.from({ length: 23 }, (_, i) => ({ name: `Block ${i + 1}`, gender: WOMEN.includes(i + 1) ? 'female' : 'male' }));

// Adds them one time to a campus with "Manipal" in its name. After that an admin keeps the list,
// so a hostel that an admin renamed or removed does not come back when the server starts again.
export async function addHostels(pool) {
  await pool.query(
    `INSERT INTO areas (block_id, name, gender) SELECT b.id, h.name, h.gender FROM blocks b, unnest($1::text[], $2::text[]) h(name, gender)
     WHERE NOT b.demo AND b.name ILIKE '%manipal%' AND NOT EXISTS (SELECT 1 FROM areas WHERE block_id = b.id AND gender IS NOT NULL)
     ON CONFLICT (block_id, lower(name)) DO UPDATE SET gender = EXCLUDED.gender`,
    [HOSTELS.map((h) => h.name), HOSTELS.map((h) => h.gender)]);
}
