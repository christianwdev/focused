use super::*;
use focused::domain::ipc::IpcEnvelope;
use focused::domain::state::{default_state, default_sync_config};
use std::time::Duration;
use tao::platform::run_return::EventLoopExtRunReturn;
use tao::platform::windows::EventLoopBuilderExtWindows;

/// Run after building the renderer with a desktop and WebView2 available.
/// Serve in-memory data only, without acquiring the app mutex or running guard workers.
#[test]
#[ignore = "requires a built renderer, WebView2 and interactive Windows desktop"]
fn renderer_hides_both_windows() {
    let mut event_loop = EventLoopBuilder::<UserEvent>::with_user_event()
        .with_any_thread(true)
        .build();
    let proxy = event_loop.create_proxy();
    let initial = default_state(Utc::now(), &store::today_key());
    let (window, hwnd) =
        build_main_window(&event_loop, initial.settings.view_mode, false, 1.0, false);
    let state = Arc::new(Mutex::new(initial));
    let webview = build_webview(&window, proxy.clone());
    let (drawer_window, drawer_hwnd) = build_mini_drawer_window(&window, &event_loop, false, 1.0);
    let drawer_webview = build_mini_drawer_webview(&drawer_window, proxy.clone());
    let mut tray_ctrl = TrayController::new();
    let mut geometry = WindowGeometry::new();
    window.set_visible(true);
    let deadline = Instant::now() + Duration::from_secs(15);
    let mut hides = 0;
    event_loop.run_return(|event, _, flow| {
        *flow = ControlFlow::WaitUntil(deadline);
        if Instant::now() >= deadline {
            *flow = ControlFlow::Exit;
            return;
        }
        let Event::UserEvent(UserEvent::Ipc { from_drawer, raw }) = event else {
            return;
        };
        let caller_webview = if from_drawer {
            &drawer_webview
        } else {
            &webview
        };
        let request: IpcEnvelope = serde_json::from_str(&raw).unwrap();
        let hiding = matches!(request.command, IpcCommand::WindowHideToTray);
        let opening = matches!(request.command, IpcCommand::WindowSetMiniExpanded(_));
        match request.command {
            IpcCommand::SyncGetConfig => {
                resolve_ipc(caller_webview, request.id, &json!(default_sync_config()));
                webview
                    .evaluate_script(
                        r#"
                    const check = setInterval(() => {
                        const button = document.querySelector('button[title^="Hide to"]');
                        if (button) { clearInterval(check); button.click(); }
                    }, 50);
                "#,
                    )
                    .unwrap();
                return;
            }
            IpcCommand::StateGet
            | IpcCommand::WindowGetMiniPlacement
            | IpcCommand::WindowSetMiniExpanded(_)
            | IpcCommand::WindowHideToTray => {}
            other => panic!("unexpected smoke test command {other:?}"),
        }
        let mut ctx = ShellContext {
            state: &state,
            window: &window,
            hwnd,
            webview: &webview,
            drawer_window: &drawer_window,
            drawer_hwnd,
            drawer_webview: &drawer_webview,
            caller_webview,
            tray_ctrl: &mut tray_ctrl,
            geometry: &mut geometry,
            proxy: &proxy,
            control_flow: flow,
        };
        handle_ipc_message(&raw, &mut ctx);
        if opening {
            assert!(drawer_window.is_visible());
            webview
                .evaluate_script(
                    r#"document.querySelector('button[title="Hide to tray"]').click()"#,
                )
                .unwrap();
        }
        if hiding {
            hides += 1;
            assert!(!window.is_visible());
            assert!(!drawer_window.is_visible());
            if hides == 2 {
                *flow = ControlFlow::Exit;
                return;
            }
            toggle_visibility(&window);
            let pill = focused::domain::models::ViewMode::Pill;
            geometry.apply_mode(&window, hwnd, drawer_hwnd, pill);
            let snapshot = {
                let mut s = lock_state(&state);
                s.settings.view_mode = pill;
                serde_json::to_string(&*s).unwrap()
            };
            push_state_json_to_webview(&webview, &snapshot);
            webview
                .evaluate_script(
                    r#"
                const openDrawer = setInterval(() => {
                    const button = document.querySelector('button.mini-collapse-btn');
                    if (button) { clearInterval(openDrawer); button.click(); }
                }, 50);
            "#,
                )
                .unwrap();
        }
    });
    assert_eq!(
        hides, 2,
        "expected hide requests from both full and compact views"
    );
}
