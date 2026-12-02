import { Role } from '@prisma/client';
import { BALANCE_ELIGIBLE_ROLES } from '../src/balances/balances.service';

describe('BALANCE_ELIGIBLE_ROLES', () => {
  it('includes staff, manager, hr_admin, and org_owner, and never root', () => {
    expect(BALANCE_ELIGIBLE_ROLES).toContain(Role.staff);
    expect(BALANCE_ELIGIBLE_ROLES).toContain(Role.manager);
    expect(BALANCE_ELIGIBLE_ROLES).toContain(Role.hr_admin);
    expect(BALANCE_ELIGIBLE_ROLES).toContain(Role.org_owner);
    expect(BALANCE_ELIGIBLE_ROLES).not.toContain(Role.root);
    expect(BALANCE_ELIGIBLE_ROLES).toHaveLength(4);
  });
});
