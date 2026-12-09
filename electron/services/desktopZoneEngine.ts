import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  ApplyZoneLayoutResult,
  DesktopZoneDef,
  DesktopZoneSnapshot,
  LiveDesktopIcon,
  LiveDesktopState,
  ZoneVisualStyle,
} from '../../shared/types';
import { classifyDesktopIcon, computeZoneLayoutPlan } from './zonePlanner';
import {
  appendZoneSnapshot,
  getDataDir,
  loadUserData,
  markZoneSnapshotRestored,
  saveActiveZoneProfile,
} from './storageService';

const execFileAsync = promisify(execFile);

const SHARED_COM_CS = `
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class KapsulDesktopBridge {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    interface IShellWindows {
        int Count { get; }
        [return: MarshalAs(UnmanagedType.IDispatch)]
        object Item([In, MarshalAs(UnmanagedType.Struct)] object index);
        void _NewEnum(); void Register(); void RegisterPending(); void Revoke(); void OnNavigate(); void OnActivated();
        [return: MarshalAs(UnmanagedType.IDispatch)]
        object FindWindowSW([In, MarshalAs(UnmanagedType.Struct)] ref object pvarLoc, [In, MarshalAs(UnmanagedType.Struct)] ref object pvarLocRoot, int swClass, out int pHWND, int swfwOptions);
    }

    [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IServiceProvider {
        [PreserveSig] int QueryService(ref Guid guidService, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppvObject);
    }

    [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellBrowser {
        void GetWindow(out IntPtr phwnd); void ContextSensitiveHelp(bool fEnterMode);
        void InsertMenusSB(); void SetMenuSB(); void RemoveMenusSB(); void SetStatusTextSB();
        void EnableModelessSB(); void TranslateAcceleratorSB(); void BrowseObject(); void GetViewStateStream();
        void GetControlWindow(); void SendControlMsg();
        [PreserveSig] int QueryActiveShellView([MarshalAs(UnmanagedType.IUnknown)] out object ppshv);
    }

    [ComImport, Guid("1af3a467-214f-4298-908e-06b03e0b39f9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFolderView2 {
        [PreserveSig] int GetCurrentViewMode(out uint pViewMode);
        [PreserveSig] int SetCurrentViewMode(uint ViewMode);
        [PreserveSig] int GetFolder(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
        [PreserveSig] int Item(int iItemIndex, out IntPtr ppidl);
        [PreserveSig] int ItemCount(uint uFlags, out int pcItems);
        [PreserveSig] int Items(uint uFlags, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
        [PreserveSig] int GetSelectionMarkedItem(out int piItem);
        [PreserveSig] int GetFocusedItem(out int piItem);
        [PreserveSig] int GetItemPosition(IntPtr pidl, out POINT ppt);
        [PreserveSig] int GetSpacing(ref POINT ppt);
        [PreserveSig] int GetDefaultSpacing(out POINT ppt);
        [PreserveSig] int GetAutoArrange();
        [PreserveSig] int SelectItem(int iItem, uint dwFlags);
        [PreserveSig] int SelectAndPositionItems(
            uint cidl,
            [In, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] IntPtr[] apidl,
            [In, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] POINT[] apt,
            uint dwFlags);
        [PreserveSig] int SetGroupBy(IntPtr key, bool fAscending);
        [PreserveSig] int GetGroupBy(IntPtr pkey, out bool pfAscending);
        [PreserveSig] int SetViewProperty(IntPtr pidl, IntPtr propkey, IntPtr propvar);
        [PreserveSig] int GetViewProperty(IntPtr pidl, IntPtr propkey, IntPtr ppropvar);
        [PreserveSig] int SetTileViewProperties(IntPtr pidl, string pszPropList);
        [PreserveSig] int SetExtendedTileViewProperties(IntPtr pidl, string pszPropList);
        [PreserveSig] int SetText(int iType, string pwszText);
        [PreserveSig] int SetCurrentFolderFlags(uint dwMask, uint dwFlags);
        [PreserveSig] int GetCurrentFolderFlags(out uint pdwFlags);
    }

    [ComImport, Guid("000214E6-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellFolder {
        void ParseDisplayName(); void EnumObjects(); void BindToObject(); void BindToStorage();
        void CompareIDs(); void CreateViewObject(); void GetAttributesOf(); void GetUIObjectOf();
        [PreserveSig] int GetDisplayNameOf(IntPtr pidl, uint uFlags, IntPtr pName);
    }

    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)]
    static extern int StrRetToBuf(IntPtr pstr, IntPtr pidl, StringBuilder pszBuf, int cchBuf);
    [DllImport("ole32.dll")]
    static extern void CoTaskMemFree(IntPtr pv);
    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr dpiFlag);
    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int nIndex);
    [DllImport("user32.dll")]
    static extern uint GetDpiForSystem();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool SystemParametersInfo(uint uiAction, uint uiParam, StringBuilder pvParam, uint fWinIni);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool SystemParametersInfo(uint uiAction, uint uiParam, string pvParam, uint fWinIni);
    [DllImport("user32.dll")]
    static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref RECT pvParam, uint fWinIni);

    const uint FWF_AUTOARRANGE = 0x00000001;
    const uint FWF_SNAPTOGRID  = 0x00080000;
    const uint SVSI_POSITIONITEM = 0x00000080;

    static void EnableDpi() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
    }

    static IFolderView2 GetDesktopView(out IShellFolder sf) {
        var swType = Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39"));
        var sw = (IShellWindows)Activator.CreateInstance(swType);
        object loc = 0, root = 0; int hwnd;
        var disp = sw.FindWindowSW(ref loc, ref root, 8, out hwnd, 1);
        var sp = (IServiceProvider)disp;
        var sidTop = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837");
        var iidSb = new Guid("000214E2-0000-0000-C000-000000000046");
        object sbObj; sp.QueryService(ref sidTop, ref iidSb, out sbObj);
        object svObj; ((IShellBrowser)sbObj).QueryActiveShellView(out svObj);
        var fv2 = (IFolderView2)svObj;
        var iidSf = new Guid("000214E6-0000-0000-C000-000000000046");
        object sfObj; fv2.GetFolder(ref iidSf, out sfObj);
        sf = (IShellFolder)sfObj;
        return fv2;
    }

    static string GetName(IShellFolder sf, IntPtr pidl, uint flags) {
        IntPtr pStrRet = Marshal.AllocCoTaskMem(272);
        try {
            for (int b = 0; b < 272; b++) Marshal.WriteByte(pStrRet, b, 0);
            if (sf.GetDisplayNameOf(pidl, flags, pStrRet) != 0) return "";
            var sb = new StringBuilder(512);
            StrRetToBuf(pStrRet, pidl, sb, sb.Capacity);
            return sb.ToString();
        } finally {
            Marshal.FreeCoTaskMem(pStrRet);
        }
    }

    public class IconInfo {
        public int index;
        public string name;
        public string parsingPath;
        public int x;
        public int y;
    }

    public class StateSnapshot {
        public int screenWidth;
        public int screenHeight;
        public int workX;
        public int workY;
        public int workWidth;
        public int workHeight;
        public int dpi;
        public int spacingX;
        public int spacingY;
        public uint folderFlags;
        public string wallpaperPath;
        public List<IconInfo> icons = new List<IconInfo>();
    }

    public static StateSnapshot ReadState() {
        EnableDpi();
        var s = new StateSnapshot();
        s.screenWidth = GetSystemMetrics(0);
        s.screenHeight = GetSystemMetrics(1);
        s.dpi = (int)GetDpiForSystem();
        RECT wa = new RECT();
        if (SystemParametersInfo(0x0030 /* SPI_GETWORKAREA */, 0, ref wa, 0)) {
            s.workX = wa.Left;
            s.workY = wa.Top;
            s.workWidth = wa.Right - wa.Left;
            s.workHeight = wa.Bottom - wa.Top;
        } else {
            s.workX = 0; s.workY = 0; s.workWidth = s.screenWidth; s.workHeight = s.screenHeight - 48;
        }

        var wp = new StringBuilder(1024);
        SystemParametersInfo(0x0073 /* SPI_GETDESKWALLPAPER */, (uint)wp.Capacity, wp, 0);
        s.wallpaperPath = wp.ToString();

        IShellFolder sf;
        var fv2 = GetDesktopView(out sf);
        fv2.GetCurrentFolderFlags(out s.folderFlags);
        POINT spc = new POINT();
        if (fv2.GetSpacing(ref spc) == 0 && spc.X > 0 && spc.Y > 0) {
            s.spacingX = spc.X;
            s.spacingY = spc.Y;
        } else {
            s.spacingX = 76; s.spacingY = 100;
        }

        int count = 0;
        fv2.ItemCount(0, out count);
        for (int i = 0; i < count; i++) {
            IntPtr pidl;
            if (fv2.Item(i, out pidl) == 0 && pidl != IntPtr.Zero) {
                POINT pt;
                fv2.GetItemPosition(pidl, out pt);
                s.icons.Add(new IconInfo {
                    index = i,
                    name = GetName(sf, pidl, 0),
                    parsingPath = GetName(sf, pidl, 0x8000),
                    x = pt.X,
                    y = pt.Y
                });
                CoTaskMemFree(pidl);
            }
        }
        return s;
    }

    public static int PositionIcons(string[] parsingPaths, string[] names, int[] xs, int[] ys, bool disableAutoArrange, bool restoreFlags, uint targetFlags) {
        EnableDpi();
        IShellFolder sf;
        var fv2 = GetDesktopView(out sf);

        if (disableAutoArrange) {
            fv2.SetCurrentFolderFlags(FWF_AUTOARRANGE | FWF_SNAPTOGRID, 0);
        }

        int count = 0;
        fv2.ItemCount(0, out count);
        var byPath = new Dictionary<string, POINT>(StringComparer.OrdinalIgnoreCase);
        var byName = new Dictionary<string, POINT>(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < parsingPaths.Length; i++) {
            var pt = new POINT { X = xs[i], Y = ys[i] };
            if (!string.IsNullOrEmpty(parsingPaths[i]) && !byPath.ContainsKey(parsingPaths[i]))
                byPath[parsingPaths[i]] = pt;
            if (!string.IsNullOrEmpty(names[i]) && !byName.ContainsKey(names[i]))
                byName[names[i]] = pt;
        }

        var pidls = new List<IntPtr>();
        var pts = new List<POINT>();
        for (int i = 0; i < count; i++) {
            IntPtr pidl;
            if (fv2.Item(i, out pidl) == 0 && pidl != IntPtr.Zero) {
                string pPath = GetName(sf, pidl, 0x8000);
                string dName = GetName(sf, pidl, 0);
                POINT target;
                if (byPath.TryGetValue(pPath, out target) || byName.TryGetValue(dName, out target)) {
                    pidls.Add(pidl);
                    pts.Add(target);
                } else {
                    CoTaskMemFree(pidl);
                }
            }
        }

        int positioned = 0;
        if (pidls.Count > 0) {
            int hr = fv2.SelectAndPositionItems((uint)pidls.Count, pidls.ToArray(), pts.ToArray(), SVSI_POSITIONITEM);
            if (hr == 0) {
                positioned = pidls.Count;
            } else {
                // Safe per-item fallback if Explorer rejects batch
                for (int i = 0; i < pidls.Count; i++) {
                    if (fv2.SelectAndPositionItems(1, new IntPtr[] { pidls[i] }, new POINT[] { pts[i] }, SVSI_POSITIONITEM) == 0) {
                        positioned++;
                    }
                }
            }
            foreach (var p in pidls) CoTaskMemFree(p);
        }

        if (restoreFlags) {
            fv2.SetCurrentFolderFlags(FWF_AUTOARRANGE | FWF_SNAPTOGRID, targetFlags & (FWF_AUTOARRANGE | FWF_SNAPTOGRID));
        }

        return positioned;
    }

    public class PositionReport {
        public int positioned;
        public List<string> unplaced = new List<string>();
    }

    public static PositionReport PositionIconsDetailed(string[] parsingPaths, string[] names, int[] xs, int[] ys, bool disableAutoArrange, bool restoreFlags, uint targetFlags) {
        EnableDpi();
        var report = new PositionReport();
        IShellFolder sf;
        var fv2 = GetDesktopView(out sf);

        if (disableAutoArrange) {
            fv2.SetCurrentFolderFlags(FWF_AUTOARRANGE | FWF_SNAPTOGRID, 0);
        }

        int count = 0;
        fv2.ItemCount(0, out count);
        var byPath = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var byName = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < parsingPaths.Length; i++) {
            if (!string.IsNullOrEmpty(parsingPaths[i]) && !byPath.ContainsKey(parsingPaths[i]))
                byPath[parsingPaths[i]] = i;
            if (!string.IsNullOrEmpty(names[i]) && !byName.ContainsKey(names[i]))
                byName[names[i]] = i;
        }

        var pidls = new List<IntPtr>();
        var pts = new List<POINT>();
        var matchedIdx = new List<int>();
        var placedSet = new HashSet<int>();

        for (int i = 0; i < count; i++) {
            IntPtr pidl;
            if (fv2.Item(i, out pidl) == 0 && pidl != IntPtr.Zero) {
                string pPath = GetName(sf, pidl, 0x8000);
                string dName = GetName(sf, pidl, 0);
                int idx;
                if (byPath.TryGetValue(pPath, out idx) || byName.TryGetValue(dName, out idx)) {
                    pidls.Add(pidl);
                    pts.Add(new POINT { X = xs[idx], Y = ys[idx] });
                    matchedIdx.Add(idx);
                } else {
                    CoTaskMemFree(pidl);
                }
            }
        }

        if (pidls.Count > 0) {
            int hr = fv2.SelectAndPositionItems((uint)pidls.Count, pidls.ToArray(), pts.ToArray(), SVSI_POSITIONITEM);
            if (hr == 0) {
                report.positioned = pidls.Count;
                for (int i = 0; i < matchedIdx.Count; i++) placedSet.Add(matchedIdx[i]);
            } else {
                for (int i = 0; i < pidls.Count; i++) {
                    if (fv2.SelectAndPositionItems(1, new IntPtr[] { pidls[i] }, new POINT[] { pts[i] }, SVSI_POSITIONITEM) == 0) {
                        report.positioned++;
                        placedSet.Add(matchedIdx[i]);
                    }
                }
            }
            foreach (var p in pidls) CoTaskMemFree(p);
        }

        for (int i = 0; i < parsingPaths.Length; i++) {
            if (!placedSet.Contains(i)) {
                string label = !string.IsNullOrEmpty(names[i]) ? names[i] : parsingPaths[i];
                if (!string.IsNullOrEmpty(label)) report.unplaced.Add(label);
            }
        }

        if (restoreFlags) {
            fv2.SetCurrentFolderFlags(FWF_AUTOARRANGE | FWF_SNAPTOGRID, targetFlags & (FWF_AUTOARRANGE | FWF_SNAPTOGRID));
        }

        return report;
    }

    public static bool SetWallpaper(string imagePath) {
        return SystemParametersInfo(0x0014 /* SPI_SETDESKWALLPAPER */, 0, imagePath, 0x01 | 0x02);
    }

    public static string MakePreviewBase64(string imagePath, int maxWidth) {
        if (string.IsNullOrEmpty(imagePath) || !File.Exists(imagePath)) return "";
        using (var src = Image.FromFile(imagePath)) {
            int w = Math.Min(maxWidth, src.Width);
            int h = Math.Max(1, (int)Math.Round(src.Height * ((double)w / src.Width)));
            using (var bmp = new Bitmap(w, h))
            using (var g = Graphics.FromImage(bmp)) {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(src, 0, 0, w, h);
                using (var ms = new MemoryStream()) {
                    bmp.Save(ms, ImageFormat.Jpeg);
                    return "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
                }
            }
        }
    }

    static GraphicsPath RoundedRect(Rectangle r, int radius) {
        int d = radius * 2;
        var gp = new GraphicsPath();
        gp.AddArc(r.X, r.Y, d, d, 180, 90);
        gp.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        gp.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        gp.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        gp.CloseFigure();
        return gp;
    }

    static Color ParseHex(string hex, int alpha) {
        hex = (hex ?? "#f59e0b").TrimStart('#');
        if (hex.Length != 6) return Color.FromArgb(alpha, 245, 158, 11);
        int r = Convert.ToInt32(hex.Substring(0, 2), 16);
        int g = Convert.ToInt32(hex.Substring(2, 2), 16);
        int b = Convert.ToInt32(hex.Substring(4, 2), 16);
        return Color.FromArgb(alpha, r, g, b);
    }

    public static void RenderZoneWallpaper(
        int width,
        int height,
        int dpi,
        string theme,
        string baseImagePath,
        double panelOpacity,
        bool showSubtitles,
        bool showGridOverlay,
        string[] zoneTitles,
        string[] zoneSubtitles,
        string[] zoneAccents,
        int[] rx,
        int[] ry,
        int[] rw,
        int[] rh,
        string outPath
    ) {
        float scale = Math.Max(1f, dpi / 96f);
        using (var bmp = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        using (var g = Graphics.FromImage(bmp)) {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;

            // 1. Background Base
            bool drewImage = false;
            if ((theme == "current-wallpaper" || theme == "custom-image") && !string.IsNullOrEmpty(baseImagePath) && File.Exists(baseImagePath)) {
                try {
                    using (var img = Image.FromFile(baseImagePath)) {
                        double imgRatio = (double)img.Width / img.Height;
                        double scrRatio = (double)width / height;
                        Rectangle srcRect;
                        if (imgRatio > scrRatio) {
                            int cropW = (int)(img.Height * scrRatio);
                            srcRect = new Rectangle((img.Width - cropW) / 2, 0, cropW, img.Height);
                        } else {
                            int cropH = (int)(img.Width / scrRatio);
                            srcRect = new Rectangle(0, (img.Height - cropH) / 2, img.Width, cropH);
                        }
                        g.DrawImage(img, new Rectangle(0, 0, width, height), srcRect, GraphicsUnit.Pixel);
                        // Soft contrast veil so headers stay legible
                        using (var veil = new SolidBrush(Color.FromArgb(46, 8, 10, 15))) {
                            g.FillRectangle(veil, 0, 0, width, height);
                        }
                        drewImage = true;
                    }
                } catch {}
            }

            if (!drewImage) {
                Color c1 = Color.FromArgb(255, 11, 12, 16);
                Color c2 = Color.FromArgb(255, 17, 19, 26);
                if (theme == "midnight-slate") {
                    c1 = Color.FromArgb(255, 10, 16, 29);
                    c2 = Color.FromArgb(255, 17, 25, 42);
                } else if (theme == "amber-studio") {
                    c1 = Color.FromArgb(255, 17, 15, 13);
                    c2 = Color.FromArgb(255, 25, 21, 17);
                }
                using (var bg = new LinearGradientBrush(new Rectangle(0, 0, width, height), c1, c2, 135f)) {
                    g.FillRectangle(bg, 0, 0, width, height);
                }
                // Subtle architectural dot grid
                int step = (int)(28 * scale);
                using (var dotBrush = new SolidBrush(Color.FromArgb(26, 255, 255, 255))) {
                    for (int gx = step; gx < width; gx += step) {
                        for (int gy = step; gy < height; gy += step) {
                            g.FillRectangle(dotBrush, gx, gy, 2, 2);
                        }
                    }
                }
            }

            // 2. Render Labeled Zone Frames
            int alpha = Math.Max(60, Math.Min(245, (int)Math.Round(panelOpacity * 255)));
            int headerH = (int)Math.Round(48 * scale);
            int radius = (int)Math.Round(14 * scale);

            using (var titleFont = new Font("Segoe UI Semibold", 13.5f * scale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (var subFont = new Font("Segoe UI", 11f * scale, FontStyle.Regular, GraphicsUnit.Pixel))
            using (var titleBrush = new SolidBrush(Color.FromArgb(245, 242, 239, 233)))
            using (var subBrush = new SolidBrush(Color.FromArgb(165, 175, 185, 200)))
            using (var dividerPen = new Pen(Color.FromArgb(42, 255, 255, 255), 1f))
            using (var sfLeft = new StringFormat { Alignment = StringAlignment.Near, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
            using (var sfRight = new StringFormat { Alignment = StringAlignment.Far, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap }) {
                for (int i = 0; i < zoneTitles.Length; i++) {
                    var rect = new Rectangle(rx[i], ry[i], rw[i], rh[i]);
                    if (rect.Width < 40 || rect.Height < 40) continue;

                    Color accent = ParseHex(zoneAccents[i], 255);
                    Color accentSoft = ParseHex(zoneAccents[i], 95);

                    using (var gp = RoundedRect(rect, radius)) {
                        // Frosted obsidian panel fill
                        using (var panelBrush = new SolidBrush(Color.FromArgb(alpha, 13, 15, 21))) {
                            g.FillPath(panelBrush, gp);
                        }

                        // Clipped header band + accent top bar + optional inner dot grid
                        g.SetClip(gp);

                        using (var headBrush = new SolidBrush(Color.FromArgb(Math.Min(255, alpha + 26), 19, 22, 30))) {
                            g.FillRectangle(headBrush, rect.X, rect.Y, rect.Width, headerH);
                        }

                        // Top accent line
                        using (var barBrush = new SolidBrush(accent)) {
                            g.FillRectangle(barBrush, rect.X, rect.Y, rect.Width, Math.Max(3, (int)(3 * scale)));
                        }

                        // Optional subtle inner grid inside icon drop zone
                        if (showGridOverlay) {
                            int gStep = (int)(26 * scale);
                            using (var innerDot = new SolidBrush(Color.FromArgb(18, 255, 255, 255))) {
                                for (int dx = rect.X + gStep; dx < rect.Right - 8; dx += gStep) {
                                    for (int dy = rect.Y + headerH + gStep; dy < rect.Bottom - 8; dy += gStep) {
                                        g.FillRectangle(innerDot, dx, dy, 2, 2);
                                    }
                                }
                            }
                        }

                        // Header bottom divider
                        g.DrawLine(dividerPen, rect.X, rect.Y + headerH, rect.Right, rect.Y + headerH);

                        // Accent LED dot + Title
                        int dotSz = (int)(9 * scale);
                        int dotX = rect.X + (int)(16 * scale);
                        int dotY = rect.Y + (headerH - dotSz) / 2 + 1;
                        using (var dotB = new SolidBrush(accent)) {
                            g.FillEllipse(dotB, dotX, dotY, dotSz, dotSz);
                        }

                        var titleRect = new RectangleF(dotX + dotSz + (10 * scale), rect.Y + (3 * scale), rect.Width - (40 * scale), headerH - (3 * scale));
                        g.DrawString(zoneTitles[i], titleFont, titleBrush, titleRect, sfLeft);

                        if (showSubtitles && !string.IsNullOrEmpty(zoneSubtitles[i]) && rect.Width >= (340 * scale)) {
                            var subRect = new RectangleF(rect.X + (rect.Width * 0.45f), rect.Y + (3 * scale), (rect.Width * 0.55f) - (16 * scale), headerH - (3 * scale));
                            g.DrawString(zoneSubtitles[i], subFont, subBrush, subRect, sfRight);
                        }

                        g.ResetClip();

                        // Crisp outer border
                        using (var borderPen = new Pen(accentSoft, 1.25f)) {
                            g.DrawPath(borderPen, gp);
                        }
                    }
                }
            }

            Directory.CreateDirectory(Path.GetDirectoryName(outPath));
            bmp.Save(outPath, ImageFormat.Png);
        }
    }
}
`;

function getWallpapersDir(): string {
  return path.join(getDataDir(), 'wallpapers');
}

async function runBridgeScript<T>(bodyPs: string, envVars: Record<string, string> = {}): Promise<T> {
  await fs.mkdir(getDataDir(), { recursive: true });
  const scriptPath = path.join(
    getDataDir(),
    `kapsul-bridge-${crypto.randomBytes(4).toString('hex')}.ps1`
  );

  const fullScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$csCode = @'
${SHARED_COM_CS}
'@
if (-not ('KapsulDesktopBridge' -as [type])) {
  Add-Type -TypeDefinition $csCode -Language CSharp -ReferencedAssemblies System.Drawing
}
${bodyPs}
`;
  await fs.writeFile(scriptPath, `\uFEFF${fullScript}`, 'utf-8');

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      {
        maxBuffer: 25 * 1024 * 1024,
        timeout: 30000,
        windowsHide: true,
        env: { ...process.env, ...envVars },
      }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return {} as T;
    return JSON.parse(trimmed) as T;
  } finally {
    await fs.rm(scriptPath, { force: true }).catch(() => {});
  }
}

async function resolveShortcutTargetsMap(lnkPaths: string[]): Promise<Record<string, string>> {
  if (lnkPaths.length === 0) return {};
  const merged: Record<string, string> = {};
  const BATCH_SIZE = 40;
  for (let i = 0; i < lnkPaths.length; i += BATCH_SIZE) {
    const batch = lnkPaths.slice(i, i + BATCH_SIZE);
    try {
      const escaped = batch.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
      const ps = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$wsh = New-Object -ComObject WScript.Shell
$map = @{}
foreach ($p in @(${escaped})) {
  try { $map[$p] = [string]($wsh.CreateShortcut($p).TargetPath) } catch {}
}
$map | ConvertTo-Json -Compress
`;
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
        { timeout: 10000, windowsHide: true }
      );
      const parsed = JSON.parse(stdout.trim() || '{}') as Record<string, string>;
      Object.assign(merged, parsed);
    } catch {
      // continue remaining batches
    }
  }
  return merged;
}

async function readUrlTarget(urlPath: string): Promise<string> {
  try {
    const raw = await fs.readFile(urlPath, 'utf-8');
    const m = /^URL=(.+)$/im.exec(raw);
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

async function resolveBaseOriginalWallpaper(currentWallpaperPath: string): Promise<string> {
  const wallpapersDir = path.resolve(getWallpapersDir()).toLowerCase();
  const curNorm = currentWallpaperPath ? path.resolve(currentWallpaperPath).toLowerCase() : '';
  if (curNorm && !curNorm.startsWith(wallpapersDir)) {
    return currentWallpaperPath;
  }
  // Current wallpaper is already generated by Kapsül -> find clean original from snapshot history
  const data = await loadUserData();
  for (const snap of data.zoneSnapshots) {
    if (snap.originalWallpaperPath) {
      const snapNorm = path.resolve(snap.originalWallpaperPath).toLowerCase();
      if (!snapNorm.startsWith(wallpapersDir)) {
        return snap.originalWallpaperPath;
      }
    }
  }
  return currentWallpaperPath;
}

export async function readLiveDesktopState(): Promise<LiveDesktopState> {
  interface RawState {
    screenWidth: number;
    screenHeight: number;
    workX: number;
    workY: number;
    workWidth: number;
    workHeight: number;
    dpi: number;
    spacingX: number;
    spacingY: number;
    folderFlags: number;
    wallpaperPath: string;
    wallpaperStyle: string;
    tileWallpaper: string;
    previewDataUrl: string;
    icons: Array<{ index: number; name: string; parsingPath: string; x: number; y: number }>;
  }

  const raw = await runBridgeScript<RawState>(`
$st = [KapsulDesktopBridge]::ReadState()
$reg = Get-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -ErrorAction SilentlyContinue
$preview = ""
try {
  if ($st.wallpaperPath -and (Test-Path -LiteralPath $st.wallpaperPath)) {
    $preview = [KapsulDesktopBridge]::MakePreviewBase64($st.wallpaperPath, 640)
  }
} catch {}
[PSCustomObject]@{
  screenWidth = $st.screenWidth
  screenHeight = $st.screenHeight
  workX = $st.workX
  workY = $st.workY
  workWidth = $st.workWidth
  workHeight = $st.workHeight
  dpi = $st.dpi
  spacingX = $st.spacingX
  spacingY = $st.spacingY
  folderFlags = $st.folderFlags
  wallpaperPath = $st.wallpaperPath
  wallpaperStyle = [string]($reg.WallpaperStyle)
  tileWallpaper = [string]($reg.TileWallpaper)
  previewDataUrl = $preview
  icons = $st.icons
} | ConvertTo-Json -Depth 4 -Compress
`);

  const rawIcons = Array.isArray(raw.icons) ? raw.icons : raw.icons ? [raw.icons] : [];
  const lnkPaths = rawIcons
    .filter((i) => i.parsingPath && /\.lnk$/i.test(i.parsingPath))
    .map((i) => i.parsingPath);

  const lnkTargets = await resolveShortcutTargetsMap(lnkPaths);

  const icons: LiveDesktopIcon[] = [];
  for (const item of rawIcons) {
    const isSystemIcon = !item.parsingPath || item.parsingPath.startsWith('::');
    let isDirectory = false;
    let isShortcut = false;
    let shortcutTarget = '';

    if (!isSystemIcon) {
      const ext = path.extname(item.parsingPath).toLowerCase();
      isShortcut = ext === '.lnk' || ext === '.url' || ext === '.appref-ms';
      if (ext === '.lnk') {
        shortcutTarget = lnkTargets[item.parsingPath] || '';
      } else if (ext === '.url') {
        shortcutTarget = await readUrlTarget(item.parsingPath);
      } else {
        try {
          const stat = await fs.stat(item.parsingPath);
          isDirectory = stat.isDirectory();
        } catch {
          isDirectory = false;
        }
      }
    }

    const semanticGroup = classifyDesktopIcon({
      name: item.name,
      parsingPath: item.parsingPath,
      isDirectory,
      shortcutTarget,
    });

    icons.push({
      index: item.index,
      name: item.name,
      parsingPath: item.parsingPath,
      x: item.x,
      y: item.y,
      isSystemIcon,
      isDirectory,
      isShortcut,
      semanticGroup,
    });
  }

  // Prefer previewing the clean base wallpaper if current wallpaper is already a Kapsül-rendered one
  const cleanWp = await resolveBaseOriginalWallpaper(raw.wallpaperPath || '');
  let previewUrl = raw.previewDataUrl || null;
  if (cleanWp && cleanWp !== raw.wallpaperPath) {
    try {
      const res = await runBridgeScript<{ preview: string }>(
        `[PSCustomObject]@{ preview = [KapsulDesktopBridge]::MakePreviewBase64($env:KAPSUL_WP, 640) } | ConvertTo-Json -Compress`,
        { KAPSUL_WP: cleanWp }
      );
      if (res.preview) previewUrl = res.preview;
    } catch {
      // keep existing preview
    }
  }

  return {
    screenWidth: raw.screenWidth || 1920,
    screenHeight: raw.screenHeight || 1080,
    workArea: {
      x: raw.workX || 0,
      y: raw.workY || 0,
      width: raw.workWidth || 1920,
      height: raw.workHeight || 1032,
    },
    dpi: raw.dpi || 96,
    spacing: {
      x: raw.spacingX || 76,
      y: raw.spacingY || 100,
    },
    folderFlags: raw.folderFlags || 0,
    autoArrange: Boolean((raw.folderFlags || 0) & 0x00000001),
    snapToGrid: Boolean((raw.folderFlags || 0) & 0x00080000),
    currentWallpaperPath: cleanWp || raw.wallpaperPath || '',
    wallpaperStyle: raw.wallpaperStyle || '10',
    tileWallpaper: raw.tileWallpaper || '0',
    wallpaperPreviewDataUrl: previewUrl,
    icons,
  };
}

async function pruneOldGeneratedWallpapers(keepPath: string | null): Promise<void> {
  try {
    const dir = getWallpapersDir();
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const data = await loadUserData();
    const protectedPaths = new Set<string>();
    if (keepPath) protectedPaths.add(path.resolve(keepPath).toLowerCase());
    for (const snap of data.zoneSnapshots) {
      if (snap.originalWallpaperPath) {
        protectedPaths.add(path.resolve(snap.originalWallpaperPath).toLowerCase());
      }
    }

    const generated = entries
      .filter((e) => e.isFile() && /^kapsul-zones-\d+\.png$/i.test(e.name))
      .map((e) => ({ name: e.name, fullPath: path.join(dir, e.name) }))
      .sort((a, b) => b.name.localeCompare(a.name));

    // Keep newest 5 generated wallpapers + any referenced/active wallpaper
    for (const item of generated.slice(5)) {
      if (protectedPaths.has(path.resolve(item.fullPath).toLowerCase())) continue;
      await fs.rm(item.fullPath, { force: true }).catch(() => {});
    }
  } catch {
    // non-fatal cleanup
  }
}

export async function getImagePreviewDataUrl(imagePath: string): Promise<string | null> {
  if (!imagePath) return null;
  try {
    const res = await runBridgeScript<{ preview: string }>(
      `[PSCustomObject]@{ preview = [KapsulDesktopBridge]::MakePreviewBase64($env:KAPSUL_IMG, 640) } | ConvertTo-Json -Compress`,
      { KAPSUL_IMG: imagePath }
    );
    return res.preview || null;
  } catch {
    return null;
  }
}

export async function applyDesktopZoneLayout(params: {
  label: string;
  profileId?: string | null;
  profileName?: string | null;
  patternId?: import('../../shared/types').ZonePatternId;
  zones: DesktopZoneDef[];
  style: ZoneVisualStyle;
  manualOverrides: Record<string, string>;
}): Promise<ApplyZoneLayoutResult> {
  const liveState = await readLiveDesktopState();
  const plan = computeZoneLayoutPlan(liveState, params.zones, params.manualOverrides);

  const originalWp = await resolveBaseOriginalWallpaper(liveState.currentWallpaperPath);
  const snapshotId = `zsnap-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  const snapshot: DesktopZoneSnapshot = {
    id: snapshotId,
    createdAt: new Date().toISOString(),
    label: params.label,
    originalWallpaperPath: originalWp,
    originalWallpaperStyle: liveState.wallpaperStyle || '10',
    originalTileWallpaper: liveState.tileWallpaper || '0',
    originalFolderFlags: liveState.folderFlags,
    icons: liveState.icons.map((i) => ({
      name: i.name,
      parsingPath: i.parsingPath,
      x: i.x,
      y: i.y,
    })),
    restored: false,
  };
  await appendZoneSnapshot(snapshot);

  let generatedWallpaperPath: string | null = null;
  const payloadFile = path.join(getDataDir(), `zone-apply-${crypto.randomBytes(4).toString('hex')}.json`);

  if (params.style.applyWallpaper) {
    await fs.mkdir(getWallpapersDir(), { recursive: true });
    generatedWallpaperPath = path.join(getWallpapersDir(), `kapsul-zones-${Date.now()}.png`);
  }

  const baseImg =
    params.style.theme === 'custom-image' && params.style.customImagePath
      ? params.style.customImagePath
      : originalWp;

  const payload = {
    screenWidth: liveState.screenWidth,
    screenHeight: liveState.screenHeight,
    dpi: liveState.dpi,
    applyWallpaper: params.style.applyWallpaper,
    applyIconPositions: params.style.applyIconPositions,
    theme: params.style.theme,
    baseImagePath: baseImg,
    panelOpacity: params.style.panelOpacity,
    showSubtitles: params.style.showSubtitles,
    showGridOverlay: params.style.showGridOverlay,
    outWallpaperPath: generatedWallpaperPath || '',
    zones: plan.zones.map((z) => ({
      title: z.title,
      subtitle: z.subtitle,
      accent: z.accent,
      x: z.pxRect.x,
      y: z.pxRect.y,
      w: z.pxRect.width,
      h: z.pxRect.height,
    })),
    placements: plan.placements.map((p) => ({
      parsingPath: p.parsingPath,
      name: p.name,
      x: p.x,
      y: p.y,
    })),
  };

  await fs.writeFile(payloadFile, `\uFEFF${JSON.stringify(payload)}`, 'utf-8');

  let execRes: { positioned: number; wallpaperOk: boolean };
  try {
    execRes = await runBridgeScript<{ positioned: number; wallpaperOk: boolean }>(
      `
$p = Get-Content -LiteralPath $env:KAPSUL_PAYLOAD -Raw -Encoding UTF8 | ConvertFrom-Json
$wpOk = $false
if ($p.applyWallpaper -and $p.outWallpaperPath) {
  $titles = [string[]]@($p.zones | ForEach-Object { [string]$_.title })
  $subs   = [string[]]@($p.zones | ForEach-Object { [string]$_.subtitle })
  $accs   = [string[]]@($p.zones | ForEach-Object { [string]$_.accent })
  $rx     = [int[]]@($p.zones | ForEach-Object { [int]$_.x })
  $ry     = [int[]]@($p.zones | ForEach-Object { [int]$_.y })
  $rw     = [int[]]@($p.zones | ForEach-Object { [int]$_.w })
  $rh     = [int[]]@($p.zones | ForEach-Object { [int]$_.h })
  [KapsulDesktopBridge]::RenderZoneWallpaper(
    [int]$p.screenWidth, [int]$p.screenHeight, [int]$p.dpi,
    [string]$p.theme, [string]$p.baseImagePath, [double]$p.panelOpacity,
    [bool]$p.showSubtitles, [bool]$p.showGridOverlay,
    $titles, $subs, $accs, $rx, $ry, $rw, $rh, [string]$p.outWallpaperPath
  )
  Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallpaperStyle -Value '10' -ErrorAction SilentlyContinue
  Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name TileWallpaper -Value '0' -ErrorAction SilentlyContinue
  $wpOk = [KapsulDesktopBridge]::SetWallpaper([string]$p.outWallpaperPath)
}

$positioned = 0
if ($p.applyIconPositions -and @($p.placements).Count -gt 0) {
  $paths = [string[]]@($p.placements | ForEach-Object { [string]$_.parsingPath })
  $names = [string[]]@($p.placements | ForEach-Object { [string]$_.name })
  $xs    = [int[]]@($p.placements | ForEach-Object { [int]$_.x })
  $ys    = [int[]]@($p.placements | ForEach-Object { [int]$_.y })
  $positioned = [KapsulDesktopBridge]::PositionIcons($paths, $names, $xs, $ys, $true, $false, 0)
}

[PSCustomObject]@{ positioned = $positioned; wallpaperOk = $wpOk } | ConvertTo-Json -Compress
`,
      { KAPSUL_PAYLOAD: payloadFile }
    );
  } finally {
    await fs.rm(payloadFile, { force: true }).catch(() => {});
  }

  await saveActiveZoneProfile({
    profileId: params.profileId ?? null,
    profileName: params.profileName ?? null,
    patternId: params.patternId ?? 'command-quad',
    zones: params.zones,
    style: params.style,
    manualOverrides: params.manualOverrides,
    screenWidth: liveState.screenWidth,
    screenHeight: liveState.screenHeight,
    updatedAt: new Date().toISOString(),
  });

  if (generatedWallpaperPath) {
    void pruneOldGeneratedWallpapers(generatedWallpaperPath);
  }

  return {
    snapshotId,
    positionedCount: execRes.positioned || 0,
    totalIcons: plan.placements.length,
    wallpaperPath: generatedWallpaperPath,
  };
}

export async function positionSpecificIcons(
  placements: Array<{ parsingPath: string; name: string; x: number; y: number }>
): Promise<number> {
  if (placements.length === 0) return 0;
  const payloadFile = path.join(getDataDir(), `zone-pos-${crypto.randomBytes(4).toString('hex')}.json`);
  await fs.mkdir(getDataDir(), { recursive: true });
  await fs.writeFile(payloadFile, `\uFEFF${JSON.stringify({ placements })}`, 'utf-8');

  try {
    const res = await runBridgeScript<{ positioned: number }>(
      `
$p = Get-Content -LiteralPath $env:KAPSUL_POS -Raw -Encoding UTF8 | ConvertFrom-Json
$paths = [string[]]@($p.placements | ForEach-Object { [string]$_.parsingPath })
$names = [string[]]@($p.placements | ForEach-Object { [string]$_.name })
$xs    = [int[]]@($p.placements | ForEach-Object { [int]$_.x })
$ys    = [int[]]@($p.placements | ForEach-Object { [int]$_.y })
$cnt = [KapsulDesktopBridge]::PositionIcons($paths, $names, $xs, $ys, $true, $false, 0)
[PSCustomObject]@{ positioned = $cnt } | ConvertTo-Json -Compress
`,
      { KAPSUL_POS: payloadFile }
    );
    return res.positioned || 0;
  } finally {
    await fs.rm(payloadFile, { force: true }).catch(() => {});
  }
}

/**
 * Lightweight icon-only re-apply used by Anti-Scramble after display resolution / game / RDP changes.
 * Repositions icons using activeZoneProfile (or falls back to latest snapshot coordinates) without
 * re-rendering wallpaper or creating duplicate snapshots.
 */
export async function reapplyActiveZoneIconPositions(): Promise<{
  restoredIcons: number;
  reason?: string;
}> {
  const data = await loadUserData();
  if (data.activeZoneProfile && data.activeZoneProfile.zones.length > 0) {
    const liveState = await readLiveDesktopState();
    const plan = computeZoneLayoutPlan(
      liveState,
      data.activeZoneProfile.zones,
      data.activeZoneProfile.manualOverrides ?? {}
    );
    const placed = await positionSpecificIcons(
      plan.placements.map((p) => ({
        parsingPath: p.parsingPath,
        name: p.name,
        x: p.x,
        y: p.y,
      }))
    );
    return { restoredIcons: placed, reason: 'active-profile' };
  }

  const latestSnap = data.zoneSnapshots.find((s) => !s.restored) ?? data.zoneSnapshots[0];
  if (latestSnap && latestSnap.icons.length > 0) {
    const placed = await positionSpecificIcons(latestSnap.icons);
    return { restoredIcons: placed, reason: 'latest-snapshot' };
  }

  return { restoredIcons: 0, reason: 'no-layout' };
}

export async function restoreDesktopZoneSnapshot(snapshotId: string): Promise<{
  restoredIcons: number;
  totalSnapshotIcons: number;
  unplacedIcons: string[];
  restoredWallpaper: boolean;
  wallpaperWarning?: string;
}> {
  const data = await loadUserData();
  const snap = data.zoneSnapshots.find((s) => s.id === snapshotId);
  if (!snap) {
    throw new Error('Geri yüklenecek masaüstü kaydı bulunamadı.');
  }

  const payloadFile = path.join(getDataDir(), `zone-restore-${crypto.randomBytes(4).toString('hex')}.json`);
  await fs.writeFile(payloadFile, `\uFEFF${JSON.stringify(snap)}`, 'utf-8');

  let res: {
    restoredIcons: number;
    unplacedIcons?: string[] | string;
    restoredWallpaper: boolean;
    wallpaperWarning?: string;
  };
  try {
    res = await runBridgeScript<{
      restoredIcons: number;
      unplacedIcons?: string[] | string;
      restoredWallpaper: boolean;
      wallpaperWarning?: string;
    }>(
      `
$s = Get-Content -LiteralPath $env:KAPSUL_RESTORE -Raw -Encoding UTF8 | ConvertFrom-Json
$wpOk = $false
$wpWarn = ''
if ($s.originalWallpaperPath) {
  if (Test-Path -LiteralPath $s.originalWallpaperPath) {
    if ($s.originalWallpaperStyle) {
      Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallpaperStyle -Value ([string]$s.originalWallpaperStyle) -ErrorAction SilentlyContinue
    }
    if ($s.originalTileWallpaper) {
      Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name TileWallpaper -Value ([string]$s.originalTileWallpaper) -ErrorAction SilentlyContinue
    }
    $wpOk = [KapsulDesktopBridge]::SetWallpaper([string]$s.originalWallpaperPath)
    if (-not $wpOk) { $wpWarn = 'Wallpaper could not be applied by Windows.' }
  } else {
    $wpWarn = "Original wallpaper file not found: $($s.originalWallpaperPath)"
  }
}

$restored = 0
$unplaced = @()
if (@($s.icons).Count -gt 0) {
  $paths = [string[]]@($s.icons | ForEach-Object { [string]$_.parsingPath })
  $names = [string[]]@($s.icons | ForEach-Object { [string]$_.name })
  $xs    = [int[]]@($s.icons | ForEach-Object { [int]$_.x })
  $ys    = [int[]]@($s.icons | ForEach-Object { [int]$_.y })
  $rep = [KapsulDesktopBridge]::PositionIconsDetailed($paths, $names, $xs, $ys, $true, $true, [uint32]$s.originalFolderFlags)
  $restored = $rep.positioned
  $unplaced = @($rep.unplaced)
}
[PSCustomObject]@{
  restoredIcons = $restored
  unplacedIcons = $unplaced
  restoredWallpaper = $wpOk
  wallpaperWarning = $wpWarn
} | ConvertTo-Json -Compress -Depth 4
`,
      { KAPSUL_RESTORE: payloadFile }
    );
  } finally {
    await fs.rm(payloadFile, { force: true }).catch(() => {});
  }

  await markZoneSnapshotRestored(snapshotId);
  const unplacedList = Array.isArray(res.unplacedIcons)
    ? res.unplacedIcons.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : typeof res.unplacedIcons === 'string' && res.unplacedIcons.length > 0
      ? [res.unplacedIcons]
      : [];

  return {
    restoredIcons: res.restoredIcons || 0,
    totalSnapshotIcons: snap.icons.length,
    unplacedIcons: unplacedList,
    restoredWallpaper: Boolean(res.restoredWallpaper),
    wallpaperWarning: res.wallpaperWarning?.trim() || undefined,
  };
}
