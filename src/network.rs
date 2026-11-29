// This PC's address on your home network, for "Copy Network URL" and the Settings page

use crate::config;

use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use windows::Win32::NetworkManagement::IpHelper::{
    GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER,
    GAA_FLAG_SKIP_MULTICAST, GetAdaptersAddresses, IP_ADAPTER_ADDRESSES_LH,
};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};

// Windows' adapter types for a cable and for Wi-Fi. VPNs and tunnels are usually something else
const ETHERNET: u32 = 6;
const WIFI: u32 = 71;

// VPNs and virtual machine adapters that call themselves Ethernet are recognized by their description
const NOT_A_HOME_NETWORK: [&str; 10] = [
    "virtual",
    "vpn",
    "tap-",
    "hyper-v",
    "vmware",
    "wireguard",
    "wintun",
    "tailscale",
    "zerotier",
    "bluetooth",
];

/// One network adapter's IPv4 address, and what's needed to judge it
struct Adapter {
    ip: Ipv4Addr,
    kind: u32,
    has_gateway: bool, // connected to a router
    description: String,
}

/// The address other devices on your network can use, or None if this PC isn't on a network
pub fn lan_address() -> Option<Ipv4Addr> {
    best_address(&adapters(), route_address())
}

/// A real cable or Wi-Fi adapter with a private address wins (one with a router first)
/// If there's none, the address Windows uses to reach the internet, as before.
fn best_address(adapters: &[Adapter], route: Option<Ipv4Addr>) -> Option<Ipv4Addr> {
    adapters
        .iter()
        .filter(|a| {
            let description = a.description.to_lowercase();
            (a.kind == ETHERNET || a.kind == WIFI)
                && a.ip.is_private()
                && !NOT_A_HOME_NETWORK.iter().any(|w| description.contains(w))
        })
        // highest wins: has a router, then the one Windows already uses
        .max_by_key(|a| (a.has_gateway, Some(a.ip) == route))
        .map(|a| a.ip)
        .or(route)
}

/// The local address Windows would use to reach an outside address (a VPN's, if one is on).
/// A UDP "connect" only picks a route; nothing is sent
fn route_address() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) => Some(ip),
        IpAddr::V6(_) => None,
    }
}

/// The IPv4 addresses of every adapter that's connected
fn adapters() -> Vec<Adapter> {
    let flags = GAA_FLAG_INCLUDE_GATEWAYS
        | GAA_FLAG_SKIP_ANYCAST
        | GAA_FLAG_SKIP_MULTICAST
        | GAA_FLAG_SKIP_DNS_SERVER;
    let mut found = Vec::new();
    // Windows fills one block of memory with a linked list. u64s keep it correctly aligned
    let mut size = 32 * 1024u32;
    for _ in 0..3 {
        let mut buffer = vec![0u64; size as usize / 8 + 1];
        let first = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        let result =
            unsafe { GetAdaptersAddresses(AF_INET.0 as u32, flags, None, Some(first), &mut size) };
        if result == 111 {
            continue; // ERROR_BUFFER_OVERFLOW: size now says how much is needed
        }
        if result != 0 {
            break;
        }
        // Each pointer stays valid while `buffer` is alive
        let mut next = first;
        while let Some(adapter) = unsafe { next.as_ref() } {
            next = adapter.Next;
            if adapter.OperStatus != IfOperStatusUp {
                continue;
            }
            let description = unsafe { adapter.Description.to_string() }.unwrap_or_default();
            let mut address = adapter.FirstUnicastAddress;
            while let Some(entry) = unsafe { address.as_ref() } {
                address = entry.Next;
                let Some(socket) = (unsafe { entry.Address.lpSockaddr.as_ref() }) else {
                    continue;
                };
                if socket.sa_family != AF_INET {
                    continue;
                }
                let v4 = unsafe { &*entry.Address.lpSockaddr.cast::<SOCKADDR_IN>() };
                let ip = Ipv4Addr::from(unsafe { v4.sin_addr.S_un.S_addr }.to_ne_bytes());
                found.push(Adapter {
                    ip,
                    kind: adapter.IfType,
                    has_gateway: !adapter.FirstGatewayAddress.is_null(),
                    description: description.clone(),
                });
            }
        }
        break;
    }
    found
}

/// Builds the overlay address for a theme, using the port from config.toml
pub(crate) fn overlay_url(host: &str, theme: &str) -> String {
    let port = config::get().port;
    if theme == "default" {
        format!("http://{host}:{port}/overlay.html")
    } else {
        format!("http://{host}:{port}/overlay.html?theme={theme}")
    }
}

/// Can other devices connect with this bind_address?
pub(crate) fn others_can_connect(bind: &str) -> bool {
    let bind = bind.trim();
    bind != "localhost" && !bind.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

/// The host part of the address other devices use, given bind_address and this PC's network address
fn host_for_others(bind: &str, lan: Option<Ipv4Addr>) -> Option<String> {
    let bind = bind.trim();
    if !others_can_connect(bind) {
        return None;
    }
    match bind {
        "0.0.0.0" => lan.map(|ip| ip.to_string()), // every network: use this PC's address
        "::" => None,                              // IPv6 only: there's no simple address to give
        other if other.contains(':') => Some(format!("[{other}]")), // an IPv6 address needs [ ] in a URL
        other => Some(other.to_string()), // a specific address was set: use it
    }
}

/// The address other devices use to reach the overlay, or None if only this PC can connect
/// (or this PC isn't on a network right now)
pub(crate) fn network_host() -> Option<String> {
    let cfg = config::get();
    if !has_network_url(&cfg.bind_address) {
        return None; // don't look up the network when it isn't needed
    }
    host_for_others(&cfg.bind_address, lan_address())
}

/// Whether there can be an address to give other devices with this bind_address
pub(crate) fn has_network_url(bind: &str) -> bool {
    others_can_connect(bind) && bind.trim() != "::" // "::" is IPv6 only: there's no simple address
}

#[cfg(test)]
mod tests {
    use super::*;

    fn adapter(ip: &str, kind: u32, has_gateway: bool, description: &str) -> Adapter {
        Adapter {
            ip: ip.parse().unwrap(),
            kind,
            has_gateway,
            description: description.into(),
        }
    }

    fn ip(text: &str) -> Option<Ipv4Addr> {
        Some(text.parse().unwrap())
    }

    // 0.3.3: with a VPN on, the network address shown was the VPN's, which other devices can't reach
    #[test]
    fn the_home_network_wins_over_a_vpn() {
        let list = [
            adapter("10.5.0.2", 53, true, "WireGuard Tunnel"),
            adapter("10.8.0.6", ETHERNET, true, "TAP-Windows Adapter V9"),
            adapter("192.168.1.20", WIFI, true, "Intel(R) Wi-Fi 6 AX201"),
        ];
        assert_eq!(best_address(&list, ip("10.5.0.2")), ip("192.168.1.20"));
    }

    #[test]
    fn virtual_machine_adapters_are_ignored() {
        let list = [
            adapter(
                "192.168.56.1",
                ETHERNET,
                false,
                "VirtualBox Host-Only Ethernet Adapter",
            ),
            adapter(
                "172.20.0.1",
                ETHERNET,
                false,
                "Hyper-V Virtual Ethernet Adapter",
            ),
            adapter(
                "10.0.0.5",
                ETHERNET,
                true,
                "Realtek PCIe GbE Family Controller",
            ),
        ];
        assert_eq!(best_address(&list, ip("10.0.0.5")), ip("10.0.0.5"));
        // on their own they're ignored too, even with no other network
        assert_eq!(best_address(&list[..1], None), None);
        assert_eq!(best_address(&list[1..2], None), None);
    }

    #[test]
    fn with_cable_and_wifi_the_one_windows_uses_wins() {
        let list = [
            adapter("192.168.1.20", WIFI, true, "Wi-Fi"),
            adapter("192.168.1.30", ETHERNET, true, "Ethernet"),
        ];
        assert_eq!(best_address(&list, ip("192.168.1.30")), ip("192.168.1.30"));
        assert_eq!(best_address(&list, ip("192.168.1.20")), ip("192.168.1.20"));
    }

    #[test]
    fn a_network_without_internet_still_has_an_address() {
        let list = [adapter("192.168.1.20", ETHERNET, false, "Ethernet")];
        assert_eq!(best_address(&list, None), ip("192.168.1.20"));
    }

    #[test]
    fn with_nothing_recognized_the_old_choice_is_kept() {
        let list = [adapter("203.0.113.7", ETHERNET, true, "Ethernet")];
        assert_eq!(best_address(&list, ip("203.0.113.7")), ip("203.0.113.7"));
        assert_eq!(best_address(&[], None), None);
    }
    // 0.3.3: Copy Network URL was missing if the network wasn't up when the app started
    #[test]
    fn copy_network_url_depends_on_the_setting_not_the_network() {
        for bind in ["127.0.0.1", " 127.0.0.1 ", "localhost", "::1"] {
            assert!(!others_can_connect(bind), "{bind:?}");
        }
        for bind in ["0.0.0.0", "192.168.1.20", "::"] {
            assert!(others_can_connect(bind), "{bind:?}");
        }
    }

    #[test]
    fn there_is_no_network_url_for_this_pc_only_or_ipv6_any() {
        assert!(has_network_url("0.0.0.0"));
        assert!(has_network_url("192.168.1.20"));
        assert!(!has_network_url("127.0.0.1"));
        // 0.3.4 showed Copy Network URL for "::", which could only fail
        assert!(!has_network_url(" :: "));
    }

    #[test]
    fn the_network_url_uses_the_right_host() {
        let lan = Some("192.168.1.20".parse().unwrap());
        let host = |bind, lan| host_for_others(bind, lan);
        assert_eq!(host("0.0.0.0", lan).as_deref(), Some("192.168.1.20"));
        assert_eq!(host("0.0.0.0", None), None);
        assert_eq!(host("127.0.0.1", lan), None);
        assert_eq!(host("10.0.0.5", lan).as_deref(), Some("10.0.0.5"));
        assert_eq!(host("fd00::5", lan).as_deref(), Some("[fd00::5]"));
        assert_eq!(host("::", lan), None); // 0.3.3 gave the broken "http://:::5000/..."
    }
}
