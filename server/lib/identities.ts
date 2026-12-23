import type { RoleId, SessionUser } from '../../shared/types.js'

/** 示例身份仅 DEMO_AUTH_ENABLED 时可用，禁止当作生产认证。登录、内容管理、造价权限分开。 */
export const DEMO_IDENTITIES: Record<
  RoleId,
  Omit<SessionUser, 'id'> & { loginId: string; note: string }
> = {
  demo_viewer: {
    loginId: 'demo_viewer',
    displayName: '示例·普通用户',
    role: 'demo_viewer',
    permissions: [
      'metrics:public',
      'content:read_published',
      'content:submit',
      'content:own',
    ],
    watermark: '示例身份·普通用户',
    note: '登录后可投稿、点赞与评论；审核前不公开；无造价明细、无审核队列',
  },
  demo_contributor: {
    loginId: 'demo_contributor',
    displayName: '示例·投稿人',
    role: 'demo_contributor',
    permissions: [
      'metrics:public',
      'content:read_published',
      'content:submit',
      'content:own',
      'metrics:progress_watch',
    ],
    watermark: '示例身份·投稿',
    note: '可投稿/评论/撤回本人内容；不可审核、不可见造价授权字段',
  },
  demo_cost: {
    loginId: 'demo_cost',
    displayName: '示例·造价授权',
    role: 'demo_cost',
    permissions: [
      'metrics:public',
      'content:read_published',
      'cost:read',
      'cost:write',
      'admin:enter',
      'metrics:hualong',
      'metrics:progress_watch',
      'content:submit',
      'content:own',
      'reports:read_restricted',
    ],
    watermark: '示例身份·造价授权·禁止外传',
    note: '可读取并维护造价明细与受限行业报告；登录用户同样可投稿互动；不等于审核员，也不能改授权名单'
  },
  demo_reviewer: {
    loginId: 'demo_reviewer',
    displayName: '示例·内容审核',
    role: 'demo_reviewer',
    permissions: [
      'metrics:public',
      'content:read_published',
      'content:review',
      'content:manage',
      'content:submit',
      'content:own',
      'admin:enter',
      'metrics:pending_review',
      'metrics:progress_watch',
      'metrics:hualong',
      'reports:read_restricted',
    ],
    watermark: '示例身份·审核员·非造价授权',
    note: '可审核并维护专题、经验、同行、关键链介绍与行业报告；可读受限行业报告，但明确不等于造价授权，不可读取造价明细',
  },
  demo_admin: {
    loginId: 'demo_admin',
    displayName: '示例·系统管理',
    role: 'demo_admin',
    permissions: [
      'metrics:public',
      'content:read_published',
      'admin:enter',
      'catalog:manage',
      'cost:grant',
    ],
    watermark: '示例身份·系统管理·非造价授权',
    note: '可维护机组、规划、华龙和造价授权名单；默认不能读取造价明细，也不能审核内容',
  },
}

export function buildSessionUser(role: RoleId): SessionUser {
  const base = DEMO_IDENTITIES[role]
  return {
    id: `demo:${role}`,
    displayName: base.displayName,
    role: base.role,
    permissions: [...base.permissions],
    watermark: base.watermark,
  }
}

export function hasPermission(
  user: SessionUser | null | undefined,
  perm: string,
): boolean {
  return Boolean(user?.permissions.includes(perm))
}
