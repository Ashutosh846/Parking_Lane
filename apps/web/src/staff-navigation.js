// UI navigation only. API authorization and route guards remain unchanged.
const A = 'NMC_ADMIN', T = 'TRAFFIC_POLICE', S = 'SURVEY_OFFICER';

const links = [
    ['Analytics', '/staff/analytics', [A]],
    ['Overview', '/staff/dashboard', [T, S]],
    ['Parking areas', '/staff/parking', [A, T, S]],
    ['Add parking', '/staff/parking/new', [A, S]],
    ['Review queue', '/staff/reviews', [T]],
    ['Parking revisions', '/staff/revisions', [T]],
    ['Survey areas', '/staff/areas', [A]],
    ['Survey assignments', '/staff/assignments', [S]],
    ['Restricted zones', '/staff/restricted-zones', [A, T]],
    ['Citizen reports', '/staff/reports', [A, T]],
    ['Staff users', '/staff/users', [A]],
    ['Audit history', '/staff/audit', [A, T, S]],
    ['My profile', '/staff/profile', [A, T, S]]
];

export function staffNavigation(user) {
    return links.filter(([, path, roles]) => roles.includes(user.role) &&
        (!user.mustChangePassword || path === '/staff/profile'));
}

export function staffLandingPath(user) {
    if (user.mustChangePassword) return '/staff/profile';
    return user.role === A ? '/staff/analytics' : '/staff/dashboard';
}
