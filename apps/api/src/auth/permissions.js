'use strict';

const PERMISSIONS = {
  admin: [
    'users.manage',
    'companies.view',
    'companies.manage',
    'companies.archive',
    'visits.view',
    'visits.manage',
    'assessments.view',
    'assessments.edit',
    'assessments.validate',
    'assessments.manage',
    'reports.view',
    'exports.create',
    'backups.manage',
  ],
  field_expert: [
    'companies.view',
    'companies.manage',
    'visits.view',
    'visits.manage',
    'assessments.view',
    'assessments.edit',
    'assessments.validate',
    'reports.view',
    'exports.create',
  ],
  viewer: [
    'companies.view',
    'visits.view',
    'assessments.view',
    'reports.view',
    'exports.create',
  ],
  // Firma portal kullanıcısı: HİÇBİR admin/saha yetkisi YOK. Yalnız kendi firmasının
  // portal görünümü. Veri izolasyonu, portal servis/route'unda company_id ile sağlanır;
  // bu rol admin endpoint'lerine erişse bile requirePermission ile 403 alır.
  company_user: [
    'portal.view',
  ],
};

function getPermissionsForRole(role) {
  return [...(PERMISSIONS[role] || [])];
}

function hasPermission(role, permission) {
  return getPermissionsForRole(role).includes(permission);
}

module.exports = { PERMISSIONS, getPermissionsForRole, hasPermission };
