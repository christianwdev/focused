use super::*;
use focused::domain::ipc::IpcEnvelope;
use focused::domain::state::{default_state, default_sync_config};
use std::time::Duration;
use tao::platform::run_return::EventLoopExtRunReturn;
use tao::platform::windows::{EventLoopBuilderExtWindows, WindowExtWindows};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetWindowLongPtrW, ShowWindow, GWL_EXSTYLE, SW_RESTORE, WS_EX_LAYERED, WS_EX_TOPMOST,
};

/// Run after building the renderer with a desktop and WebView2 available.
/// Use temporary storage, without acquiring the app mutex or running guard workers.
#[test]
#[ignore = "requires a built renderer, WebView2 and interactive Windows desktop"]
fn desktop_workflows() {
    let mut event_loop = EventLoopBuilder::<UserEvent>::with_user_event()
        .with_any_thread(true)
        .build();
    let proxy = event_loop.create_proxy();
    let today = store::today_key();
    let mut initial = default_state(Utc::now(), &today);
    initial.tasks[0].tag = "Long project with spaces".into();
    initial.tasks[0].notes = "[ ] Verify the layout".into();
    initial.tasks[0].today_seconds = 90;
    initial.tasks[0].total_seconds = 7200;
    initial.daily_stats.get_mut(&today).unwrap().worked_seconds = 90;
    let expected_focus = initial.tasks[2].id.clone();
    let window = build_main_window(&event_loop, initial.settings.view_mode, true, 1.0, false);
    let hwnd = window.hwnd() as HWND;
    let state = Arc::new(Mutex::new(initial));
    let writes = proxy.clone();
    let mut agent_api = agent_api::AgentApi::new(0, move |pending| {
        let _ = writes.send_event(UserEvent::AgentWrite(pending));
    });
    let webview = build_webview(&window, proxy.clone());
    let drawer_window = build_mini_drawer_window(&window, &event_loop, true, 1.0);
    let drawer_hwnd = drawer_window.hwnd() as HWND;
    let drawer_webview = build_mini_drawer_webview(&drawer_window, proxy.clone());
    let mut tray_ctrl = TrayController::new();
    let mut geometry = WindowGeometry::new();
    let mut updating = false;
    // A second instance restores the main HWND directly. Tao's visibility
    // cache is still false when the user next clicks the pin.
    // SAFETY: This is the test's own live main window.
    unsafe {
        ShowWindow(hwnd, SW_RESTORE);
    }
    let deadline = Instant::now() + Duration::from_secs(45);
    let normal_size = window.inner_size();
    let mut hides = 0;
    let mut pins = 0;
    event_loop.run_return(|event, _, flow| {
        *flow = ControlFlow::WaitUntil(deadline);
        if Instant::now() >= deadline {
            *flow = ControlFlow::Exit;
            return;
        }
        if let Event::UserEvent(UserEvent::AgentWrite(pending)) = event {
            agent_api.apply(*pending, &state, store::try_save_state, |s| {
                let snapshot = serde_json::to_string(s).unwrap();
                push_state_json_to_webview(&webview, &snapshot);
                push_state_json_to_webview(&drawer_webview, &snapshot);
            });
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
        assert!(!raw.starts_with("smoke-error:"), "{raw}");
        if raw == "smoke:agent-write" {
            let status =
                agent_api.control(focused::domain::ipc::AgentApiAction::RevealWrite, &state);
            let host = status["endpoint"]
                .as_str()
                .unwrap()
                .strip_prefix("http://")
                .unwrap()
                .strip_suffix("/v1/tasks")
                .unwrap()
                .to_owned();
            let token = status["writeToken"].as_str().unwrap().to_owned();
            let id = lock_state(&state)
                .tasks
                .iter()
                .find(|t| t.project_id.is_empty() && t.pinned)
                .unwrap()
                .id
                .clone();
            std::thread::spawn(move || {
                agent_api::tests::send_json(
                    &host,
                    &token,
                    &format!("PATCH /v1/tasks/{id}"),
                    &json!({"title":"Agent checked in"}),
                    "smoke",
                );
            });
            return;
        }
        if let Some(params) = raw.strip_prefix("smoke:mouse:") {
            use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
            use windows_core::{w, HSTRING};
            use wry::WebViewExtWindows;
            let done =
                CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|result, _| result));
            // SAFETY: Wry owns this test-only controller on the event-loop thread.
            // Dispatch inside this WebView only, without moving the user's cursor.
            unsafe {
                webview
                    .controller()
                    .CoreWebView2()
                    .unwrap()
                    .CallDevToolsProtocolMethod(
                        w!("Input.dispatchMouseEvent"),
                        &HSTRING::from(params),
                        &done,
                    )
                    .unwrap();
            }
            return;
        }
        if matches!(raw.as_str(), "smoke:wide" | "smoke:narrow") {
            assert!(!window.is_maximized());
            if raw == "smoke:wide" {
                assert_eq!(window.inner_size(), normal_size);
                window.set_inner_size(tao::dpi::LogicalSize::new(880.0, 600.0));
            } else {
                window.set_inner_size(normal_size);
            }
            return;
        }
        let request: IpcEnvelope = serde_json::from_str(&raw).unwrap();
        let maximize = match &request.command {
            IpcCommand::WindowMaximize(args) => args.maximized,
            _ => None,
        };
        let pinning = matches!(request.command, IpcCommand::SettingsUpdate(_));
        let hiding = matches!(request.command, IpcCommand::WindowHideToTray);
        let focusing = matches!(request.command, IpcCommand::TimerStart(_));
        match request.command {
            IpcCommand::SyncGetConfig => {
                resolve_ipc(caller_webview, request.id, &json!(default_sync_config()));
                webview
                    .evaluate_script(include_str!("window_smoke.js"))
                    .unwrap();
                return;
            }
            IpcCommand::StateGet
            | IpcCommand::AgentApi(_)
            | IpcCommand::AgentEditing(_)
            | IpcCommand::TasksAdd(_)
            | IpcCommand::WindowMaximize(_)
            | IpcCommand::Project(_)
            | IpcCommand::WindowGetMiniPlacement
            | IpcCommand::WindowSetMiniExpanded(_)
            | IpcCommand::TasksUpdate(_)
            | IpcCommand::TasksReorderList(_)
            | IpcCommand::TimerConfig(_)
            | IpcCommand::TimerPause
            | IpcCommand::TimerStart(_)
            | IpcCommand::WindowSetViewMode(_)
            | IpcCommand::SettingsUpdate(_)
            | IpcCommand::WindowHideToTray => {}
            other => panic!("unexpected smoke test command {other:?}"),
        }
        let mut ctx = ShellContext {
            updating: &mut updating,
            agent_api: &mut agent_api,
            state: &state,
            window: &window,
            webview: &webview,
            drawer_window: &drawer_window,
            drawer_webview: &drawer_webview,
            caller_webview,
            tray_ctrl: &mut tray_ctrl,
            geometry: &mut geometry,
            proxy: &proxy,
            control_flow: flow,
        };
        handle_ipc_message(&raw, &mut ctx);
        if let Some(expected) = maximize {
            assert!(window.fullscreen().is_none());
            assert_eq!(window.is_maximized(), expected);
            // Keep real desktop pointer moves from cancelling the test WebView's
            // simulated button press. The controller receives its input directly.
            // SAFETY: This HWND belongs exclusively to the temporary test window.
            unsafe {
                windows_sys::Win32::UI::Input::KeyboardAndMouse::EnableWindow(
                    hwnd,
                    i32::from(!expected),
                );
            }
            assert!(window.is_visible());
        }
        if pinning {
            pins += 1;
            assert!(window.is_visible());
            assert_eq!(
                drawer_window.is_visible(),
                hides == 1,
                "pin must preserve drawer visibility"
            );
            let top = pins % 2 == 0;
            assert_eq!(lock_state(&state).settings.always_on_top, top);
            for handle in [hwnd, drawer_hwnd] {
                // SAFETY: Both handles belong to windows kept alive by this test.
                let style = unsafe { GetWindowLongPtrW(handle, GWL_EXSTYLE) };
                assert_eq!(style & WS_EX_TOPMOST as isize != 0, top);
                assert_eq!(style & WS_EX_LAYERED as isize, 0);
            }
            if pins == 4 {
                drawer_webview
                    .evaluate_script(include_str!("window_smoke.js"))
                    .unwrap();
            }
        }
        if focusing && from_drawer {
            let s = lock_state(&state);
            assert!(s.selected_project_id.is_empty());
            let inbox: Vec<_> = s.tasks.iter().filter(|t| t.project_id.is_empty()).collect();
            assert_eq!(inbox[0].repeat_days, 31);
            assert!(inbox[0].pinned);
            assert!(inbox[0].notes.contains("[ ] Check the board"));
            assert_eq!(inbox[1].id, expected_focus);
            assert_eq!(
                s.tasks
                    .iter()
                    .filter(|t| !t.project_id.is_empty() && t.tag == "In review")
                    .count(),
                2
            );
            assert_eq!(s.timer.active_task_id.as_ref(), Some(&expected_focus));
            assert!(s.timer.running);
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
            assert!(window.is_visible());
        }
    });
    assert_eq!(pins, 4);
    assert_eq!(
        hides, 2,
        "expected hide requests from both full and compact views"
    );
}
