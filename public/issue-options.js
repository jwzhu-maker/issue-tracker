export const defaultProjectType = 'Software engineering';
export const projectTemplates = new Map([
  [defaultProjectType, ['Web', 'iOS', 'Android', 'Public', 'Staff access', 'Admin access',
    'Backend', 'Database', 'Cache/Redis', 'Load Balancer']],
  ['Construction', ['Site preparation', 'Structural work', 'Electrical', 'Plumbing', 'Inspections']],
  ['Store opening', ['Fit-out', 'Inventory', 'Point of sale', 'Staffing', 'Signage']],
  ['Company setup', ['Registration', 'Banking', 'Legal', 'Hiring', 'Office setup']],
  ['Factory setup', ['Facility layout', 'Utilities', 'Equipment installation', 'Safety', 'Commissioning']],
  ['Event planning', ['Venue', 'Registration', 'Program', 'Catering', 'Audio and lighting']],
  ['Facilities maintenance', ['Repairs', 'Cleaning', 'HVAC', 'Access control', 'Preventive maintenance']],
  ['Logistics and distribution', ['Receiving', 'Warehousing', 'Packing', 'Dispatch', 'Delivery']],
]);
export function templateAreas(projectType) {
  return ['General', ...(projectTemplates.get(projectType) || [])];
}
// Older tracker bundles import the software work areas by this name.
export const moduleChoices = templateAreas(defaultProjectType);
export const priorities = ['High', 'Medium', 'Low'];
export const descriptionLimit = 12000;
export const commentLimit = 4000;
