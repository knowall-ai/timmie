export interface ProjectContactsRecord {
  id: string;
  '@odata.etag'?: string;
  sellToCustomerNo: string;
  billToCustomerNo: string;
  sellToCompanyNo: string;
  billToCompanyNo: string;
  sellToContactNo: string;
  billToContactNo: string;
  sellToContactName: string;
  billToContactName: string;
  projectManager: string;
  managerName: string;
  managerEmail: string;
  canEditContacts: boolean;
  canEditManager: boolean;
}

export type Assignment = 'sellToContactNo' | 'billToContactNo' | 'projectManager';

export interface ProjectManager {
  userId: string;
  displayName: string;
  email: string;
}

// Standard Business Central v2.0 Contact fields. A profile URL shares Home Page with Website.
export interface ContactFields {
  displayName: string;
  jobTitle: string;
  email: string;
  phoneNumber: string;
  mobilePhoneNumber: string;
  website: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface Contact extends ContactFields {
  id: string;
  '@odata.etag'?: string;
  number: string;
  type: 'Company' | 'Person';
  companyNumber: string;
  companyName: string;
  lastInteractionDate: string;
  privacyBlocked: boolean;
}
