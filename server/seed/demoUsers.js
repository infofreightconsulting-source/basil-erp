// Demo logins added after a hospital was first generated (for example the pharmacist) are created on
// start-up, so an existing demo database gains them without a reset. Demo environment only.
import bcrypt from 'bcryptjs';
import { one, q } from '../db.js';
import { DEMO_USERS, DEMO_PASSWORD, ROLES } from './data.js';

export async function ensureDemoUsers() {
  for (const [code, name, modules] of ROLES) {
    await q(`INSERT INTO roles (code, name, modules) VALUES ($1,$2,$3) ON CONFLICT (code) DO NOTHING`, [code, name, modules]);
  }
  for (const [username, name, title, role, gender, dcode] of DEMO_USERS) {
    if (await one('SELECT 1 FROM users WHERE username=$1', [username])) continue;
    const dept = await one('SELECT id FROM departments WHERE code=$1', [dcode]);
    const staff = await one(
      `INSERT INTO staff (emp_code, name, gender, role_code, designation, department_id, active, joined_on)
       VALUES ($1,$2,$3,$4,$5,$6,true,(now() AT TIME ZONE 'Asia/Kolkata')::date) RETURNING id`,
      [`DEMO-${username.toUpperCase()}`, name, gender, role, title, dept?.id || null]);
    await q(`INSERT INTO users (staff_id, username, password_hash, role_code, display_name, title) VALUES ($1,$2,$3,$4,$5,$6)`,
      [staff.id, username, bcrypt.hashSync(DEMO_PASSWORD, 10), role, name, title]);
    console.log(`[basil] demo login added: ${username}`);
  }
}
