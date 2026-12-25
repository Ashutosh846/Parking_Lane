// PUBLIC DEMO ONLY: these credentials are intentionally delivered to every
// visitor in the client bundle. Never use this on a real municipal database.
export function signInAsDemoAdmin(login) {
    return login('admin@parklane.local', 'Ashutoshlonkar');
}

export function signInAsDemoTraffic(login) {
    return login('traffic@parklane.local', 'ParkLaneTrafficDemo2027!');
}
