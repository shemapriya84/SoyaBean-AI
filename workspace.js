import { db } from "hatchable";

export async function resolveWorkspace(req) {
  const user = req.user;
  if (!user?.id) throw new Error("Sign-in required.");
  const email = String(user.email || "").trim().toLowerCase();
  let found = await db.query(
    "SELECT workspace_id,role FROM workspace_members WHERE member_user_id=$1 AND active=true LIMIT 1",
    [user.id]
  );
  if (found.rows.length) return found.rows[0].workspace_id;

  if (email) {
    const pending = await db.query(
      "SELECT id,workspace_id FROM workspace_members WHERE lower(member_email)= $1 AND member_user_id IS NULL AND active=true LIMIT 1",
      [email]
    );
    if (pending.rows.length) {
      await db.query("UPDATE workspace_members SET member_user_id=$1 WHERE id=$2 AND member_user_id IS NULL", [user.id,pending.rows[0].id]);
      return pending.rows[0].workspace_id;
    }
  }

  const first = await db.query("SELECT id FROM users ORDER BY created_at ASC LIMIT 1");
  if (first.rows[0]?.id === user.id) {
    await db.query(
      "INSERT INTO workspace_members(workspace_id,user_id,member_user_id,member_email,role,invited_by) VALUES($1,$1,$1,$2,'admin',$1) ON CONFLICT(member_user_id) DO NOTHING",
      [user.id,email || (user.id + "@local.invalid")]
    );
    return user.id;
  }

  // New, non-invited users receive an isolated workspace of their own.
  await db.query(
    "INSERT INTO workspace_members(workspace_id,user_id,member_user_id,member_email,role,invited_by) VALUES($1,$1,$1,$2,'admin',$1) ON CONFLICT(member_user_id) DO NOTHING",
    [user.id,email || (user.id + "@local.invalid")]
  );
  return user.id;
}

export async function getWorkspaceRole(req, workspaceId) {
  const r = await db.query(
    "SELECT role FROM workspace_members WHERE workspace_id=$1 AND member_user_id=$2 AND active=true LIMIT 1",
    [workspaceId,req.user.id]
  );
  return r.rows[0]?.role || null;
}

export async function requireWorkspaceRole(req, res, workspaceId, allowed) {
  const role = await getWorkspaceRole(req, workspaceId);
  if (!role || !allowed.includes(role)) {
    res.status(403).json({error:"Your workspace role does not permit this action.",required_roles:allowed});
    return null;
  }
  return role;
}