/*
    csco_live.sp
    ------------
    Live radar data and spectator camera points for Classic Offensive.

    Live data is written to addons/sourcemod/data/csco_live.json every
    sm_live_interval seconds and read by the web panel.

    Camera points are stored per map in addons/sourcemod/configs/csco_cameras.txt
    as: map;id;name;x;y;z;pitch;yaw
*/

#include <sourcemod>
#include <sdktools>
#include <cstrike>

#pragma newdecls required
#pragma semicolon 1

#define PLUGIN_VERSION "1.0.0"
#define LIVE_FILE "data/csco_live.json"
#define CAM_FILE  "configs/csco_cameras.txt"

ConVar g_cvEnable;
ConVar g_cvInterval;
ConVar g_cvCamMethod;

Handle g_hTimer;
int g_iCamEntity[MAXPLAYERS + 1];

public Plugin myinfo =
{
    name        = "CSCO Live Radar & Cameras",
    author      = "opencode",
    description = "Writes live player positions and manages fixed spectator cameras",
    version     = PLUGIN_VERSION,
    url         = ""
};

public void OnPluginStart()
{
    g_cvEnable = CreateConVar("sm_live_enable", "1",
        "Write live player positions to data/csco_live.json (1/0).",
        FCVAR_NONE, true, 0.0, true, 1.0);
    g_cvInterval = CreateConVar("sm_live_interval", "0.5",
        "Live radar update interval in seconds.",
        FCVAR_NONE, true, 0.2, true, 5.0);
    g_cvCamMethod = CreateConVar("sm_cam_method", "1",
        "Camera method: 1 = point_viewcontrol, 2 = info_target view entity.",
        FCVAR_NONE, true, 1.0, true, 2.0);

    HookConVarChange(g_cvInterval, OnCvarChanged);

    RegAdminCmd("sm_cam_add", Command_AddCam, ADMFLAG_GENERIC,
        "sm_cam_add <name> - save a camera at your current eye position and angles");
    RegAdminCmd("sm_cam_add_at", Command_AddCamAt, ADMFLAG_GENERIC,
        "sm_cam_add_at <target> <name> - save a camera at a player's eye position");
    RegAdminCmd("sm_cam_list", Command_ListCams, ADMFLAG_GENERIC,
        "sm_cam_list - list cameras on the current map");
    RegAdminCmd("sm_cam_go", Command_GoCam, ADMFLAG_GENERIC,
        "sm_cam_go <id> [target] - switch a spectator/player to a camera");
    RegAdminCmd("sm_cam_stop", Command_StopCam, ADMFLAG_GENERIC,
        "sm_cam_stop [target] - leave camera view");
    RegAdminCmd("sm_cam_del", Command_DelCam, ADMFLAG_GENERIC,
        "sm_cam_del <id> - delete a camera on the current map");
    RegAdminCmd("sm_cam_clear", Command_ClearCams, ADMFLAG_ROOT,
        "sm_cam_clear - delete all cameras on the current map");
    RegAdminCmd("sm_live_once", Command_LiveOnce, ADMFLAG_GENERIC,
        "sm_live_once - write live radar data now");
    RegAdminCmd("sm_live_status", Command_LiveStatus, ADMFLAG_GENERIC,
        "sm_live_status - show live radar status");
    RegAdminCmd("sm_cam_test", Command_CamTest, ADMFLAG_GENERIC,
        "sm_cam_test - check whether camera entities can be created");

    for (int i = 1; i <= MaxClients; i++)
    {
        g_iCamEntity[i] = -1;
    }

    StartLiveTimer();
}

public void OnMapStart()
{
    for (int i = 1; i <= MaxClients; i++)
    {
        g_iCamEntity[i] = -1;
    }
    WriteLive();
}

public void OnClientDisconnect(int client)
{
    StopCamera(client, true);
}

public void OnMapEnd()
{
    KillAllCameras();
}

public void OnPluginEnd()
{
    KillAllCameras();
}

public void OnCvarChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
    if (convar == g_cvInterval)
    {
        StartLiveTimer();
    }
}

void StartLiveTimer()
{
    if (g_hTimer != null)
    {
        KillTimer(g_hTimer);
        g_hTimer = null;
    }

    float interval = GetConVarFloat(g_cvInterval);
    if (interval < 0.2)
    {
        interval = 0.2;
    }
    g_hTimer = CreateTimer(interval, Timer_Live, _, TIMER_REPEAT);
}

public Action Timer_Live(Handle timer)
{
    if (GetConVarBool(g_cvEnable))
    {
        WriteLive();
    }
    return Plugin_Continue;
}

void JsonEscape(const char[] input, char[] output, int maxlen)
{
    int j = 0;
    for (int i = 0; input[i] != '\0' && j < maxlen - 6; i++)
    {
        char c = input[i];
        if (c == '"' || c == '\\')
        {
            output[j++] = '\\';
            output[j++] = c;
        }
        else if (c == '\n')
        {
            output[j++] = '\\';
            output[j++] = 'n';
        }
        else if (c == '\r')
        {
            output[j++] = '\\';
            output[j++] = 'r';
        }
        else if (c == '\t')
        {
            output[j++] = '\\';
            output[j++] = 't';
        }
        else if ((c & 0xFF) < 0x20)
        {
            output[j++] = ' ';
        }
        else
        {
            output[j++] = c;
        }
    }
    output[j] = '\0';
}

void WriteLive()
{
    char map[64];
    GetCurrentMap(map, sizeof(map));
    if (map[0] == '\0')
    {
        return;
    }

    char path[PLATFORM_MAX_PATH];
    BuildPath(Path_SM, path, sizeof(path), LIVE_FILE);

    File file = OpenFile(path, "w");
    if (file == null)
    {
        LogError("Cannot write live radar file: %s", path);
        return;
    }

    char mapEsc[160];
    JsonEscape(map, mapEsc, sizeof(mapEsc));

    file.WriteLine("{\"ts\":%d,\"game_time\":%.2f,\"map\":\"%s\",\"players\":[",
        GetTime(), GetGameTime(), mapEsc);

    bool first = true;
    char line[1024];

    for (int i = 1; i <= MaxClients; i++)
    {
        if (!IsClientInGame(i) || IsClientSourceTV(i) || IsClientReplay(i))
        {
            continue;
        }

        float origin[3];
        float eye[3];
        float angles[3];
        GetClientAbsOrigin(i, origin);
        GetClientEyePosition(i, eye);
        GetClientEyeAngles(i, angles);

        char name[128];
        char nameEsc[260];
        GetClientName(i, name, sizeof(name));
        JsonEscape(name, nameEsc, sizeof(nameEsc));

        float yaw = angles[1];
        while (yaw < 0.0)
        {
            yaw += 360.0;
        }
        while (yaw >= 360.0)
        {
            yaw -= 360.0;
        }

        int team = GetClientTeam(i);
        bool alive = IsPlayerAlive(i);
        int health = alive ? GetClientHealth(i) : 0;
        bool bot = IsFakeClient(i);

        FormatEx(line, sizeof(line),
            "%s{\"uid\":%d,\"name\":\"%s\",\"team\":%d,\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"ex\":%.1f,\"ey\":%.1f,\"ez\":%.1f,\"yaw\":%.1f,\"pitch\":%.1f,\"hp\":%d,\"alive\":%s,\"bot\":%s}",
            first ? "" : ",",
            GetClientUserId(i),
            nameEsc,
            team,
            origin[0], origin[1], origin[2],
            eye[0], eye[1], eye[2],
            yaw, angles[0],
            health,
            alive ? "true" : "false",
            bot ? "true" : "false");
        file.WriteLine("%s", line);
        first = false;
    }

    file.WriteLine("]");

    int bomb = FindEntityByClassname(-1, "CPlantedC4");
    if (bomb != -1)
    {
        float bombPos[3];
        GetEntPropVector(bomb, Prop_Send, "m_vecOrigin", bombPos);
        bool defused = GetEntProp(bomb, Prop_Send, "m_bBombDefused") != 0;
        bool beingDefused = GetEntProp(bomb, Prop_Send, "m_bBeingDefused") != 0;
        float blow = GetEntPropFloat(bomb, Prop_Send, "m_flC4Blow");
        float defuseEnd = GetEntPropFloat(bomb, Prop_Send, "m_flDefuseCountDown");
        file.WriteLine(",\"bomb\":{\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"defused\":%s,\"being_defused\":%s,\"blow\":%.2f,\"defuse_end\":%.2f}",
            bombPos[0], bombPos[1], bombPos[2],
            defused ? "true" : "false",
            beingDefused ? "true" : "false",
            blow, defuseEnd);
    }

    file.WriteLine("}");
    delete file;
}

void CamPath(char[] path, int maxlen)
{
    BuildPath(Path_SM, path, maxlen, CAM_FILE);
}

int NextCamId(const char[] map)
{
    char path[PLATFORM_MAX_PATH];
    CamPath(path, sizeof(path));

    int maxId = 0;
    File file = OpenFile(path, "r");
    if (file == null)
    {
        return 1;
    }

    char line[512];
    while (file.ReadLine(line, sizeof(line)))
    {
        TrimString(line);
        char parts[8][96];
        if (ExplodeString(line, ";", parts, sizeof(parts), sizeof(parts[])) < 2)
        {
            continue;
        }
        if (StrEqual(parts[0], map, true))
        {
            int id = StringToInt(parts[1]);
            if (id > maxId)
            {
                maxId = id;
            }
        }
    }
    delete file;
    return maxId + 1;
}

void CleanCamName(char[] name, int maxlen)
{
    for (int i = 0; name[i] != '\0'; i++)
    {
        if (name[i] == ';' || name[i] == '\r' || name[i] == '\n' || name[i] == '\t')
        {
            name[i] = ' ';
        }
    }
    TrimString(name);
    if (name[0] == '\0')
    {
        strcopy(name, maxlen, "Camera");
    }
}

bool ParseCamLine(const char[] line, const char[] map, int &id, char[] name, int nameLen,
    float &x, float &y, float &z, float &pitch, float &yaw)
{
    char parts[8][96];
    if (ExplodeString(line, ";", parts, sizeof(parts), sizeof(parts[])) < 8)
    {
        return false;
    }
    if (StrEqual(parts[0], map, true) == false)
    {
        return false;
    }
    id = StringToInt(parts[1]);
    strcopy(name, nameLen, parts[2]);
    x = StringToFloat(parts[3]);
    y = StringToFloat(parts[4]);
    z = StringToFloat(parts[5]);
    pitch = StringToFloat(parts[6]);
    yaw = StringToFloat(parts[7]);
    return true;
}

bool SaveCamera(const char[] map, const char[] name, const float pos[3], const float angles[3])
{
    char path[PLATFORM_MAX_PATH];
    CamPath(path, sizeof(path));

    if (!FileExists(path))
    {
        File header = OpenFile(path, "w");
        if (header != null)
        {
            header.WriteLine("# csco cameras: map;id;name;x;y;z;pitch;yaw");
            delete header;
        }
    }

    int id = NextCamId(map);
    File file = OpenFile(path, "a");
    if (file == null)
    {
        return false;
    }
    file.WriteLine("%s;%d;%s;%.1f;%.1f;%.1f;%.2f;%.2f",
        map, id, name, pos[0], pos[1], pos[2], angles[0], angles[1]);
    delete file;
    return true;
}

void SaveCameraAtClient(int client, const char[] name)
{
    float pos[3];
    float angles[3];
    GetClientEyePosition(client, pos);
    GetClientEyeAngles(client, angles);

    char map[64];
    GetCurrentMap(map, sizeof(map));

    if (SaveCamera(map, name, pos, angles))
    {
        ReplyToCommand(client, "[CAM] Saved camera \"%s\" at %.0f %.0f %.0f.", name, pos[0], pos[1], pos[2]);
    }
    else
    {
        ReplyToCommand(client, "[CAM] Could not save camera.");
    }
}

int ResolveTarget(int caller, const char[] arg)
{
    if (arg[0] == '#')
    {
        return GetClientOfUserId(StringToInt(arg[1]));
    }
    if (StrEqual(arg, "@me", false))
    {
        return caller;
    }

    char name[128];
    for (int i = 1; i <= MaxClients; i++)
    {
        if (!IsClientInGame(i))
        {
            continue;
        }
        GetClientName(i, name, sizeof(name));
        if (StrEqual(name, arg, false))
        {
            return i;
        }
    }
    return 0;
}

public Action Command_AddCam(int client, int args)
{
    if (client == 0)
    {
        ReplyToCommand(client, "[CAM] Run this command in game.");
        return Plugin_Handled;
    }
    if (args < 1)
    {
        ReplyToCommand(client, "[CAM] Usage: sm_cam_add <name>");
        return Plugin_Handled;
    }

    char name[64];
    GetCmdArgString(name, sizeof(name));
    StripQuotes(name);
    CleanCamName(name, sizeof(name));
    SaveCameraAtClient(client, name);
    return Plugin_Handled;
}

public Action Command_AddCamAt(int client, int args)
{
    if (args < 2)
    {
        ReplyToCommand(client, "[CAM] Usage: sm_cam_add_at <target> <name>");
        return Plugin_Handled;
    }

    char targetArg[64];
    GetCmdArg(1, targetArg, sizeof(targetArg));
    int target = ResolveTarget(client, targetArg);
    if (target == 0)
    {
        ReplyToCommand(client, "[CAM] Target not found.");
        return Plugin_Handled;
    }

    char name[64];
    char part[64];
    name[0] = '\0';
    for (int i = 2; i <= args; i++)
    {
        GetCmdArg(i, part, sizeof(part));
        if (name[0] != '\0')
        {
            StrCat(name, sizeof(name), " ");
        }
        StrCat(name, sizeof(name), part);
    }
    StripQuotes(name);
    CleanCamName(name, sizeof(name));
    SaveCameraAtClient(target, name);
    return Plugin_Handled;
}

public Action Command_ListCams(int client, int args)
{
    char map[64];
    GetCurrentMap(map, sizeof(map));

    char path[PLATFORM_MAX_PATH];
    CamPath(path, sizeof(path));

    File file = OpenFile(path, "r");
    if (file == null)
    {
        ReplyToCommand(client, "[CAM] No cameras saved yet.");
        return Plugin_Handled;
    }

    int count = 0;
    char line[512];
    while (file.ReadLine(line, sizeof(line)))
    {
        TrimString(line);
        int id;
        char name[96];
        float x, y, z, pitch, yaw;
        if (ParseCamLine(line, map, id, name, sizeof(name), x, y, z, pitch, yaw))
        {
            ReplyToCommand(client, "[CAM] #%d %s (%.0f %.0f %.0f)", id, name, x, y, z);
            count++;
        }
    }
    delete file;

    if (count == 0)
    {
        ReplyToCommand(client, "[CAM] No cameras saved for %s.", map);
    }
    return Plugin_Handled;
}

public Action Command_GoCam(int client, int args)
{
    if (args < 1)
    {
        ReplyToCommand(client, "[CAM] Usage: sm_cam_go <id> [target]");
        return Plugin_Handled;
    }

    char idArg[32];
    GetCmdArg(1, idArg, sizeof(idArg));
    int wantId = StringToInt(idArg);

    int target = client;
    if (args >= 2)
    {
        char targetArg[64];
        GetCmdArg(2, targetArg, sizeof(targetArg));
        target = ResolveTarget(client, targetArg);
        if (target == 0)
        {
            ReplyToCommand(client, "[CAM] Target not found.");
            return Plugin_Handled;
        }
    }

    if (target == 0)
    {
        ReplyToCommand(client, "[CAM] Run this command in game or specify a target.");
        return Plugin_Handled;
    }

    if (IsPlayerAlive(target))
    {
        ReplyToCommand(client, "[CAM] Target must be a spectator or dead player (camera would freeze a live player).");
        return Plugin_Handled;
    }

    char map[64];
    GetCurrentMap(map, sizeof(map));

    char path[PLATFORM_MAX_PATH];
    CamPath(path, sizeof(path));

    File file = OpenFile(path, "r");
    if (file == null)
    {
        ReplyToCommand(client, "[CAM] No cameras saved yet.");
        return Plugin_Handled;
    }

    bool found = false;
    char line[512];
    char name[96];
    float x, y, z, pitch, yaw;
    while (file.ReadLine(line, sizeof(line)))
    {
        TrimString(line);
        int id;
        char camName[96];
        float cx, cy, cz, cpitch, cyaw;
        if (ParseCamLine(line, map, id, camName, sizeof(camName), cx, cy, cz, cpitch, cyaw) && id == wantId)
        {
            found = true;
            strcopy(name, sizeof(name), camName);
            x = cx;
            y = cy;
            z = cz;
            pitch = cpitch;
            yaw = cyaw;
            break;
        }
    }
    delete file;

    if (!found)
    {
        ReplyToCommand(client, "[CAM] Camera #%d not found on %s.", wantId, map);
        return Plugin_Handled;
    }

    float pos[3];
    float angles[3];
    pos[0] = x;
    pos[1] = y;
    pos[2] = z;
    angles[0] = pitch;
    angles[1] = yaw;
    angles[2] = 0.0;

    ApplyCamera(target, pos, angles);
    ReplyToCommand(client, "[CAM] Camera #%d \"%s\" -> %N.", wantId, name, target);
    return Plugin_Handled;
}

public Action Command_StopCam(int client, int args)
{
    int target = client;
    if (args >= 1)
    {
        char targetArg[64];
        GetCmdArg(1, targetArg, sizeof(targetArg));
        target = ResolveTarget(client, targetArg);
    }
    if (target == 0)
    {
        ReplyToCommand(client, "[CAM] Target not found.");
        return Plugin_Handled;
    }

    StopCamera(target, false);
    ReplyToCommand(client, "[CAM] Camera view stopped for %N.", target);
    return Plugin_Handled;
}

public Action Command_DelCam(int client, int args)
{
    if (args < 1)
    {
        ReplyToCommand(client, "[CAM] Usage: sm_cam_del <id>");
        return Plugin_Handled;
    }

    char idArg[32];
    GetCmdArg(1, idArg, sizeof(idArg));
    int wantId = StringToInt(idArg);

    char map[64];
    GetCurrentMap(map, sizeof(map));

    char path[PLATFORM_MAX_PATH];
    char tmp[PLATFORM_MAX_PATH];
    CamPath(path, sizeof(path));
    FormatEx(tmp, sizeof(tmp), "%s.tmp", path);

    File inFile = OpenFile(path, "r");
    if (inFile == null)
    {
        ReplyToCommand(client, "[CAM] No cameras saved yet.");
        return Plugin_Handled;
    }
    File outFile = OpenFile(tmp, "w");
    if (outFile == null)
    {
        delete inFile;
        ReplyToCommand(client, "[CAM] Could not write camera file.");
        return Plugin_Handled;
    }

    bool found = false;
    char line[512];
    while (inFile.ReadLine(line, sizeof(line)))
    {
        TrimString(line);
        if (line[0] == '\0')
        {
            continue;
        }
        int id;
        char name[96];
        float x, y, z, pitch, yaw;
        if (ParseCamLine(line, map, id, name, sizeof(name), x, y, z, pitch, yaw) && id == wantId)
        {
            found = true;
            continue;
        }
        outFile.WriteLine("%s", line);
    }
    delete inFile;
    delete outFile;

    if (!found)
    {
        DeleteFile(tmp);
        ReplyToCommand(client, "[CAM] Camera #%d not found on %s.", wantId, map);
        return Plugin_Handled;
    }

    DeleteFile(path);
    RenameFile(path, tmp);
    ReplyToCommand(client, "[CAM] Camera #%d deleted.", wantId);
    return Plugin_Handled;
}

public Action Command_ClearCams(int client, int args)
{
    char map[64];
    GetCurrentMap(map, sizeof(map));

    char path[PLATFORM_MAX_PATH];
    char tmp[PLATFORM_MAX_PATH];
    CamPath(path, sizeof(path));
    FormatEx(tmp, sizeof(tmp), "%s.tmp", path);

    File inFile = OpenFile(path, "r");
    if (inFile == null)
    {
        ReplyToCommand(client, "[CAM] No cameras saved yet.");
        return Plugin_Handled;
    }
    File outFile = OpenFile(tmp, "w");
    if (outFile == null)
    {
        delete inFile;
        ReplyToCommand(client, "[CAM] Could not write camera file.");
        return Plugin_Handled;
    }

    char line[512];
    while (inFile.ReadLine(line, sizeof(line)))
    {
        TrimString(line);
        if (line[0] == '\0')
        {
            continue;
        }
        int id;
        char name[96];
        float x, y, z, pitch, yaw;
        if (ParseCamLine(line, map, id, name, sizeof(name), x, y, z, pitch, yaw))
        {
            continue;
        }
        outFile.WriteLine("%s", line);
    }
    delete inFile;
    delete outFile;

    DeleteFile(path);
    RenameFile(path, tmp);
    ReplyToCommand(client, "[CAM] All cameras on %s removed.", map);
    return Plugin_Handled;
}

public Action Command_LiveOnce(int client, int args)
{
    WriteLive();
    ReplyToCommand(client, "[LIVE] Radar data written.");
    return Plugin_Handled;
}

public Action Command_LiveStatus(int client, int args)
{
    char path[PLATFORM_MAX_PATH];
    BuildPath(Path_SM, path, sizeof(path), LIVE_FILE);

    char map[64];
    GetCurrentMap(map, sizeof(map));

    int count = 0;
    for (int i = 1; i <= MaxClients; i++)
    {
        if (IsClientInGame(i) && !IsClientSourceTV(i) && !IsClientReplay(i))
        {
            count++;
        }
    }

    ReplyToCommand(client, "[LIVE] enabled=%d interval=%.2f map=%s clients=%d file=%s",
        GetConVarBool(g_cvEnable), GetConVarFloat(g_cvInterval), map, count, path);
    return Plugin_Handled;
}

public Action Command_CamTest(int client, int args)
{
    int cam = CreateEntityByName("point_viewcontrol");
    if (cam == -1)
    {
        ReplyToCommand(client, "[CAM] point_viewcontrol: not available (method 1 will fall back to info_target).");
    }
    else
    {
        DispatchSpawn(cam);
        AcceptEntityInput(cam, "Kill");
        ReplyToCommand(client, "[CAM] point_viewcontrol: OK.");
    }

    int target = CreateEntityByName("info_target");
    if (target == -1)
    {
        ReplyToCommand(client, "[CAM] info_target: not available.");
    }
    else
    {
        DispatchSpawn(target);
        AcceptEntityInput(target, "Kill");
        ReplyToCommand(client, "[CAM] info_target: OK.");
    }
    ReplyToCommand(client, "[CAM] Current method: %d", GetConVarInt(g_cvCamMethod));
    return Plugin_Handled;
}

void ApplyCamera(int client, const float pos[3], const float angles[3])
{
    StopCamera(client, false);

    int method = GetConVarInt(g_cvCamMethod);
    if (method == 1)
    {
        int cam = CreateEntityByName("point_viewcontrol");
        if (cam != -1)
        {
            DispatchKeyValue(cam, "targetname", "csco_viewcontrol");
            DispatchSpawn(cam);
            TeleportEntity(cam, pos, angles, NULL_VECTOR);
            ActivateEntity(cam);
            g_iCamEntity[client] = cam;
            AcceptEntityInput(cam, "Enable", client, client);
            return;
        }
    }

    int target = CreateEntityByName("info_target");
    if (target == -1)
    {
        LogError("Could not create camera entity for client %d", client);
        return;
    }
    DispatchSpawn(target);
    TeleportEntity(target, pos, angles, NULL_VECTOR);
    g_iCamEntity[client] = target;
    SetClientViewEntity(client, target);
}

void StopCamera(int client, bool disconnect)
{
    if (client < 1 || client > MaxClients)
    {
        return;
    }

    int ent = g_iCamEntity[client];
    g_iCamEntity[client] = -1;
    if (ent == -1 || !IsValidEntity(ent))
    {
        return;
    }

    if (!disconnect)
    {
        AcceptEntityInput(ent, "Disable", client, client);
        SetClientViewEntity(client, 0);
    }
    AcceptEntityInput(ent, "Kill");
}

void KillAllCameras()
{
    for (int i = 1; i <= MaxClients; i++)
    {
        int ent = g_iCamEntity[i];
        g_iCamEntity[i] = -1;
        if (ent != -1 && IsValidEntity(ent))
        {
            AcceptEntityInput(ent, "Disable", i, i);
            AcceptEntityInput(ent, "Kill");
        }
    }
}
