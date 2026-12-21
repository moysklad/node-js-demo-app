import { mountPage } from "../../ui/mount";
import { sdk } from "../../ui/sdk";
import { PopupPage } from "./PopupPage";
import { createOpenPopupLog } from "./open-popup-log";

// OpenPopup может прийти до монтирования React; до готовности лога сохраняем его.
const openPopupLog = createOpenPopupLog();
sdk.onOpenPopup(openPopupLog.handleOpenPopup);
sdk.autoResizeIframe();

mountPage(() => <PopupPage openPopupLog={openPopupLog} />);
