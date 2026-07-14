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
};

function getPermissionsForRole(role) {
  return [...(PERMISSIONS[role] || [])];
}

function hasPermission(role, permission) {
  return getPermissionsForRole(role).includes(permission);
}

module.exports = { PERMISSIONS, getPermissionsForRole, hasPermission };
