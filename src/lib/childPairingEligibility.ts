import { isActiveMember } from './roles';

type ChildProfile = {
  role?: string;
  isManaged?: boolean;
  hasLogin?: boolean;
  loginEnabled?: boolean;
  lifecycle?: string;
  status?: string;
  disabled?: boolean;
};

// UI guidance only. The callable independently validates the family and private login.
export function pairingBlock(child: ChildProfile) {
  if (child.role !== 'child' || !isActiveMember(child)) return 'pairInactive';
  if (child.isManaged !== true) return 'pairIndependent';
  // A newly created profile can have loginEnabled=false before its first login exists.
  if (child.hasLogin === true && child.loginEnabled === false) return 'pairDisabled';
  return null;
}
