export interface OrganizerSnapshot {
  id: string;
  companyId: string;
}

export interface RoomSnapshot {
  id: string;
  capacity: number;
  isActive: boolean;
}

export interface UserSnapshot {
  id: string;
  companyId: string;
  isActive: boolean;
}
