export type RoleCode = 'EMPLOYEE' | 'MANAGER';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  role: RoleCode;
  phone: string | null;
  whatsappAlertsEnabled: boolean;
  mustChangePassword: boolean;
  mustChangePasswordUntil: string | null;
  locationIds: string[];
  defaultLocationId: string | null;
}

export interface UserLocation {
  id: string;
  name: string;
  timezone: string;
  currency: string;
  isDefault: boolean;
}
