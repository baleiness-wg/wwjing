import { authUrl, officeUrl } from "../../../shared/api/services.js";

export function useOfficeIdentity({
  state,
  displayName,
  roomDialogVisible,
  callback,
  onResetConnection,
  isDisposed
}) {
  const {
    guestName,
    officeIdentityReady,
    officeIdentityError,
    officeAccount,
    officeCredentialKey,
    officeSessionKey,
    officeResetKey
  } = state;
  let identityPending = null;

  function officeIdentityHeaders(identity = state.officeGuestIdentity) {
    if (state.officeSessionToken && identity === state.officeGuestIdentity) return { "X-Office-Session": state.officeSessionToken };
    return identity ? { "X-Office-Guest-Id": identity.id, "X-Office-Guest-Credential": identity.credential } : {};
  }

  async function initializeOfficeIdentity() {
    if (identityPending) return identityPending;
    officeIdentityReady.value = false;
    officeIdentityError.value = "";
    identityPending = (async () => {
      const initialize = async () => {
        const savedSession = localStorage.getItem(officeSessionKey);
        if (savedSession) {
          const session = JSON.parse(savedSession);
          if (!/^[A-Za-z0-9_-]{43}$/.test(session.token || "")) throw new Error("Office 登录凭证损坏，请联系管理员处理");
          const response = await fetch(officeUrl("/api/office/guest"), { cache: "no-store", headers: { "X-Office-Session": session.token } });
          const user = await response.json().catch(() => ({}));
          if (response.status === 401) throw new Error(user.msg || "Office 登录状态已失效，请联系管理员处理");
          if (!response.ok) throw new Error(user.msg || "无法验证 Office 登录状态，请检查服务连接");
          if (user.type !== "user" || !user.username || !user.id) throw new Error("Office 登录状态无效");
          const mainToken = localStorage.getItem("wwjing_token");
          if (mainToken) {
            const response = await fetch(officeUrl("/api/office/session"), { method: "POST", cache: "no-store", headers: { Authorization: mainToken, "X-Office-Session": session.token } });
            const refreshed = await response.json().catch(() => ({}));
            if (!response.ok || refreshed.code === 1) throw new Error(refreshed.msg || "无法验证鲸界登录状态");
            const refreshedData = refreshed.data || refreshed;
            if (!refreshedData.user?.id || !refreshedData.user?.username || !/^[A-Za-z0-9_-]{43}$/.test(refreshedData.token || "")) throw new Error("Office 登录响应无效");
            localStorage.setItem(officeSessionKey, JSON.stringify({ token: refreshedData.token }));
            localStorage.setItem("office_room_list_owner_v1", `user:${refreshedData.user.id}`);
            return { account: { id: `user:${refreshedData.user.id}`, username: refreshedData.user.username }, token: refreshedData.token };
          }
          localStorage.removeItem(officeCredentialKey);
          localStorage.removeItem("office_pending_renames");
          localStorage.setItem("office_room_list_owner_v1", user.id);
          return { account: user, token: session.token };
        }

        const mainToken = localStorage.getItem("wwjing_token");
        if (mainToken) {
          const savedGuest = localStorage.getItem(officeCredentialKey);
          let guest;
          if (savedGuest) {
            try { guest = JSON.parse(savedGuest); } catch { throw new Error("本地游客凭证损坏，无法迁移"); }
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(guest?.id || "") || !/^[A-Za-z0-9_-]{43}$/.test(guest?.credential || "")) throw new Error("本地游客凭证损坏，无法迁移");
          }
          const response = await fetch(officeUrl("/api/office/session"), { method: "POST", cache: "no-store", headers: { Authorization: mainToken, ...officeIdentityHeaders(guest) } });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || result.code === 1) throw new Error(result.msg || "无法验证鲸界登录状态");
          const resultData = result.data || result;
          if (!resultData.user?.id || !resultData.user?.username || !/^[A-Za-z0-9_-]{43}$/.test(resultData.token || "")) throw new Error("Office 登录响应无效");
          if (!localStorage.getItem(officeResetKey)) {
            const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
            keys.filter((key) => key?.startsWith("office_room_password:")).forEach((key) => localStorage.removeItem(key));
            localStorage.removeItem("office_joined_rooms");
            localStorage.removeItem("office_active_room");
            localStorage.removeItem("office_pending_renames");
            localStorage.removeItem("office_display_name");
            localStorage.setItem(officeResetKey, "1");
          }
          const account = { id: `user:${resultData.user.id}`, username: resultData.user.username, type: "user" };
          localStorage.setItem(officeSessionKey, JSON.stringify({ token: resultData.token }));
          localStorage.removeItem(officeCredentialKey);
          localStorage.removeItem("office_pending_renames");
          localStorage.setItem("office_room_list_owner_v1", account.id);
          return { account, token: resultData.token };
        }

        let identity;
        const saved = localStorage.getItem(officeCredentialKey);
        if (saved) {
          try { identity = JSON.parse(saved); } catch { throw new Error("本地游客凭证损坏，请恢复原有凭证"); }
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity?.id || "") || !/^[A-Za-z0-9_-]{43}$/.test(identity?.credential || "")) throw new Error("本地游客凭证损坏，请恢复原有凭证");
          const response = await fetch(officeUrl("/api/office/guest"), { cache: "no-store", headers: officeIdentityHeaders(identity) });
          const user = await response.json().catch(() => ({}));
          if (response.status === 401) throw new Error(user.msg || "游客凭证无效，请恢复原有凭证");
          if (!response.ok) throw new Error(user.msg || "无法验证游客身份，请检查服务连接");
          if (user.id !== identity.id) throw new Error("游客身份验证结果不匹配");
        } else {
          const response = await fetch(officeUrl("/api/office/guest"), { method: "POST", cache: "no-store" });
          identity = await response.json().catch(() => ({}));
          if (!response.ok || identity.code === 1) throw new Error(identity.msg || "无法创建游客身份，请检查服务连接");
          identity = identity.data || identity;
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity?.id || "") || !/^[A-Za-z0-9_-]{43}$/.test(identity?.credential || "")) throw new Error("服务端游客凭证无效");
          localStorage.setItem(officeCredentialKey, JSON.stringify(identity));
        }
        if (!localStorage.getItem(officeResetKey)) {
          const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
          keys.filter((key) => key?.startsWith("office_room_password:")).forEach((key) => localStorage.removeItem(key));
          localStorage.removeItem("office_joined_rooms");
          localStorage.removeItem("office_active_room");
          localStorage.removeItem("office_client_id");
          localStorage.removeItem("office_pending_renames");
          localStorage.removeItem("office_display_name");
          displayName.value = "";
          localStorage.setItem(officeResetKey, "1");
        }
        const ownerKey = "office_room_list_owner_v1";
        if (localStorage.getItem(ownerKey) && localStorage.getItem(ownerKey) !== identity.id) {
          const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
          keys.filter((key) => key?.startsWith("office_room_password:")).forEach((key) => localStorage.removeItem(key));
          localStorage.removeItem("office_joined_rooms");
          localStorage.removeItem("office_active_room");
          localStorage.removeItem("office_pending_renames");
          localStorage.removeItem("office_display_name");
          displayName.value = "";
        }
        localStorage.setItem(ownerKey, identity.id);
        guestName.value = `游客${identity.id.slice(0, 8)}`;
        localStorage.setItem("office_guest_name", guestName.value);
        localStorage.setItem("office_guest_name_id", identity.id);
        return identity;
      };
      if (!navigator.locks?.request) throw new Error("浏览器不支持跨标签身份同步，请更新浏览器");
      return navigator.locks.request("office-guest-registration", initialize);
    })();
    try {
      const identity = await identityPending;
      if (isDisposed()) return;
      officeAccount.value = identity.account || null;
      state.officeSessionToken = identity.token || "";
      state.officeGuestIdentity = identity.account ? null : identity;
      state.officeClientId = identity.account
        ? (String(identity.account.id).startsWith("user:") ? String(identity.account.id) : `user:${identity.account.id}`)
        : (String(identity.id).startsWith("guest:") ? String(identity.id) : `guest:${identity.id}`);
      if (!identity.account) guestName.value = `游客${identity.id.slice(0, 8)}`;
      officeIdentityReady.value = true;
      officeIdentityError.value = "";
      callback();
    } catch (error) {
      onResetConnection();
      state.officeGuestIdentity = null;
      state.officeSessionToken = "";
      officeAccount.value = null;
      officeIdentityReady.value = false;
      roomDialogVisible.value = false;
      if (!isDisposed()) officeIdentityError.value = error.message || "游客身份初始化失败，请检查网络后重试";
    } finally { identityPending = null; }
  }

  return { officeIdentityHeaders, initializeOfficeIdentity };
}
