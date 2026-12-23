/*
	csco_bots.sp
	------------
	Управление ботами для Classic Offensive (SourceMod 1.11).

	Что умеет:
	 - меню !bots: добавить/убрать бота, количество, режим квоты,
	   сложность, заморозка, кик всех, статус;
	 - консольные команды sm_botadd, sm_botkick, sm_botkickall,
	   sm_botquota, sm_botmode, sm_botdifficulty, sm_botfreeze, sm_botstatus;
	 - сам поддерживает нужное число ботов (на старте раунда и при
	   подключении/отключении людей), потому что bot_quota в CS:GO
	   применяется не сразу и не всегда.

	ВАЖНО: сервер не должен запускаться с ключом -nobots, иначе ботов
	не будет вообще (этот ключ убран из start.bat).
*/

#include <sourcemod>
#include <sdktools>

#pragma newdecls required
#pragma semicolon 1

#define PLUGIN_VERSION "1.0.0"

#define TEAM_T  2
#define TEAM_CT 3

public Plugin myinfo =
{
	name        = "CSCO Bots",
	author      = "opencode",
	description = "Управление ботами: меню, количество, сложность, режим квоты",
	version     = PLUGIN_VERSION,
	url         = ""
};

ConVar g_cvQuota;
ConVar g_cvMode;
ConVar g_cvDifficulty;
ConVar g_cvStop;
ConVar g_cvJoinAfterPlayer;
ConVar g_cvDebug;
ConVar g_cvAdminOnly;
ConVar g_cvAuto;
ConVar g_cvCount;
ConVar g_cvFill;

Handle g_hBalance;
int    g_iBalanceTicks;
int    g_iSkipAddTicks;
int    g_iSkipKickTicks;
bool   g_bSyncing;

char g_DiffNames[4][16] = { "Легко", "Нормально", "Сложно", "Эксперт" };

// ================================================================ plugin
public void OnPluginStart()
{
	RegConsoleCmd("sm_bots",        Cmd_Bots,        "Меню управления ботами");
	RegConsoleCmd("sm_botmenu",     Cmd_Bots,        "Меню управления ботами");
	RegConsoleCmd("sm_bot",         Cmd_Bots,        "Меню управления ботами");
	RegConsoleCmd("sm_botadd",      Cmd_Add,         "Добавить бота: sm_botadd [t|ct]");
	RegConsoleCmd("sm_botkick",     Cmd_Kick,        "Убрать одного бота");
	RegConsoleCmd("sm_botkickall",  Cmd_KickAll,     "Убрать всех ботов");
	RegConsoleCmd("sm_botquota",    Cmd_Quota,       "Количество ботов: sm_botquota <0-20>");
	RegConsoleCmd("sm_botmode",     Cmd_Mode,        "Режим квоты: sm_botmode <normal|fill>");
	RegConsoleCmd("sm_botdifficulty", Cmd_Difficulty, "Сложность ботов: sm_botdifficulty <0-3>");
	RegConsoleCmd("sm_botfreeze",   Cmd_Freeze,      "Заморозить ботов: sm_botfreeze <0|1>");
	RegConsoleCmd("sm_botstatus",   Cmd_Status,      "Показать состояние ботов");

	HookEvent("round_start",         Event_RoundStart);
	HookEvent("player_disconnect",   Event_PlayerDisconnect, EventHookMode_Post);
	HookEvent("player_connect",      Event_PlayerConnect,    EventHookMode_Post);

	g_cvDebug      = CreateConVar("sm_csco_bots_debug",  "0", "Логировать действия плагина ботов", _, true, 0.0, true, 1.0);
	g_cvAdminOnly  = CreateConVar("sm_csco_bots_admin",  "0", "1 = меню и команды только для админов (флаг b)", _, true, 0.0, true, 1.0);
	g_cvAuto       = CreateConVar("sm_csco_bots_auto",   "1", "1 = плагин сам поддерживает число ботов", _, true, 0.0, true, 1.0);
	g_cvCount      = CreateConVar("sm_csco_bots_count",  "10", "Сколько ботов (обычный режим) или всего игроков (режим заполнять)", _, true, 0.0, true, 64.0);
	g_cvFill       = CreateConVar("sm_csco_bots_fill",   "1", "1 = боты заполняют свободные слоты, 0 = фиксированное число ботов", _, true, 0.0, true, 1.0);

	AutoExecConfig(true, "csco_bots");

	LogMessage("CSCO Bots %s запущен.", PLUGIN_VERSION);
}

public void OnConfigsExecuted()
{
	EnsureConVars();

	if (g_cvAuto != null && g_cvAuto.BoolValue)
	{
		SyncQuotaCvars();
	}

	if (g_cvDebug != null && g_cvDebug.BoolValue)
	{
		char mode[16];
		GetModeName(mode, sizeof(mode));
		LogMessage("BOTS: count=%d mode=%s difficulty=%d bots=%d humans=%d maxslots=%d",
			(g_cvCount != null) ? g_cvCount.IntValue : -1,
			mode,
			(g_cvDifficulty != null) ? g_cvDifficulty.IntValue : -1,
			CountBots(), CountHumans(), MaxSlots());
	}
}

void EnsureConVars()
{
	if (g_cvQuota == null)
	{
		g_cvQuota = FindConVar("bot_quota");
		if (g_cvQuota != null)
			HookConVarChange(g_cvQuota, OnBotQuotaChanged);
	}
	if (g_cvMode == null)
	{
		g_cvMode = FindConVar("bot_quota_mode");
		if (g_cvMode != null)
			HookConVarChange(g_cvMode, OnBotModeChanged);
	}
	if (g_cvDifficulty == null)        g_cvDifficulty = FindConVar("bot_difficulty");
	if (g_cvStop == null)              g_cvStop = FindConVar("bot_stop");
	if (g_cvJoinAfterPlayer == null)   g_cvJoinAfterPlayer = FindConVar("bot_join_after_player");
}

// bot_quota_mode всегда держим "normal": режим fill в CS:GO сам меняет
// bot_quota (вплоть до размера сервера), из-за чего плагин терял контроль.
// «Заполнять» реализуем сами: цель = всего игроков минус люди.
void SyncQuotaCvars()
{
	EnsureConVars();
	if (g_cvQuota == null || g_cvCount == null)
		return;

	g_bSyncing = true;
	if (g_cvMode != null)
		g_cvMode.SetString("normal");
	g_cvQuota.IntValue = TargetBots();
	g_bSyncing = false;
}

// Внешние изменения bot_quota (движок, конфиг) не принимаем как новое
// пожелание: возвращаем своё значение. Менять число ботов нужно через
// меню или sm_botquota.
public void OnBotQuotaChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (g_bSyncing || g_cvCount == null)
		return;

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("bot_quota -> %s (внешнее, возвращаю %d)", newValue, g_cvCount.IntValue);

	if (g_cvAuto != null && g_cvAuto.BoolValue)
		CreateTimer(0.5, Timer_LaterBalance, 0, TIMER_FLAG_NO_MAPCHANGE);
}

public void OnBotModeChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (g_bSyncing || g_cvFill == null)
		return;

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("bot_quota_mode -> %s (внешнее, возвращаю normal)", newValue);

	if (g_cvAuto != null && g_cvAuto.BoolValue)
		CreateTimer(0.5, Timer_LaterBalance, 0, TIMER_FLAG_NO_MAPCHANGE);
}

// ================================================================ события
public void Event_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (g_cvAuto != null && g_cvAuto.BoolValue)
		CreateTimer(3.0, Timer_BalanceLater, 0, TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_PlayerConnect(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetBool("bot"))
		return;
	CreateTimer(2.0, Timer_BalanceLater, 0, TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_PlayerDisconnect(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetBool("bot"))
		return;
	CreateTimer(1.5, Timer_LaterBalance, 0, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_BalanceLater(Handle timer)
{
	if (g_cvAuto != null && g_cvAuto.BoolValue)
		StartBalance();
	return Plugin_Stop;
}

public Action Timer_LaterBalance(Handle timer)
{
	if (g_cvAuto != null && g_cvAuto.BoolValue)
		StartBalance();
	return Plugin_Stop;
}

// ================================================================ подсчёт
int CountBots()
{
	int n = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && IsFakeClient(i))
			n++;
	}
	return n;
}

int CountHumans()
{
	int n = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && !IsClientSourceTV(i))
			n++;
	}
	return n;
}

int MaxSlots()
{
	int n = GetMaxHumanPlayers();
	if (n <= 0)
		n = MaxClients;
	return n;
}

bool IsFillMode()
{
	return (g_cvFill != null && g_cvFill.BoolValue);
}

void GetModeName(char[] buf, int size)
{
	strcopy(buf, size, IsFillMode() ? "fill" : "normal");
}

int TargetBots()
{
	if (g_cvCount == null)
		return 0;

	if (g_cvFill != null && g_cvFill.BoolValue)
	{
		int total = MaxSlots();
		if (g_cvCount.IntValue < total)
			total = g_cvCount.IntValue;
		int bots = total - CountHumans();
		return (bots > 0) ? bots : 0;
	}

	return (g_cvCount.IntValue > 0) ? g_cvCount.IntValue : 0;
}

// ================================================================ баланс
// Боты в CS:GO подключаются не мгновенно, а engine при старте карты сам
// создаёт часть ботов по bot_quota. Чтобы не добавить лишних, считаем
// «подключающихся» и держим паузу после каждого bot_add / кика.
int CountPendingBots()
{
	int n = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && !IsClientInGame(i) && IsFakeClient(i))
			n++;
	}
	return n;
}

void StartBalance()
{
	EnsureConVars();
	if (g_cvCount == null)
		return;

	SyncQuotaCvars();

	if (g_hBalance != null)
	{
		KillTimer(g_hBalance);
		g_hBalance = null;
	}
	g_iBalanceTicks = 0;
	g_iSkipAddTicks = 0;
	g_iSkipKickTicks = 0;
	g_hBalance = CreateTimer(0.5, Timer_Balance, 0, TIMER_REPEAT);
}

public Action Timer_Balance(Handle timer)
{
	g_iBalanceTicks++;
	if (g_iSkipAddTicks > 0)  g_iSkipAddTicks--;
	if (g_iSkipKickTicks > 0) g_iSkipKickTicks--;

	if (g_iBalanceTicks > 120 || g_cvCount == null)
	{
		g_hBalance = null;
		return Plugin_Stop;
	}

	int want = TargetBots();
	int bots = CountBots();
	int pending = CountPendingBots();
	int have = bots + pending;

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("BAL: want=%d bots=%d pending=%d skipAdd=%d skipKick=%d",
			want, bots, pending, g_iSkipAddTicks, g_iSkipKickTicks);

	if (have == want)
	{
		g_hBalance = null;
		return Plugin_Stop;
	}

	if (have < want)
	{
		if (g_iSkipAddTicks == 0)
		{
			ServerCommand("bot_add");
			g_iSkipAddTicks = 3;	// даём боту 1.5 с на подключение
		}
	}
	else if (g_iSkipKickTicks == 0)
	{
		if (KickOneBot())
			g_iSkipKickTicks = 2;
		else
		{
			g_hBalance = null;
			return Plugin_Stop;
		}
	}

	return Plugin_Continue;
}

bool KickOneBot()
{
	int bots[MAXPLAYERS];
	int n = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && IsFakeClient(i))
			bots[n++] = i;
	}
	if (n == 0)
		return false;

	int victim = bots[GetRandomInt(0, n - 1)];
	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("KICK bot %N", victim);
	KickClient(victim, "BOT");
	return true;
}

void AddBotCommand(const char[] team)
{
	if (StrEqual(team, "t"))
		ServerCommand("bot_add t");
	else if (StrEqual(team, "ct"))
		ServerCommand("bot_add ct");
	else
		ServerCommand("bot_add");
}

// ================================================================ доступ
bool CanUse(int client)
{
	if (client == 0)
		return true;

	if (g_cvAdminOnly == null || !g_cvAdminOnly.BoolValue)
		return true;

	if (CheckCommandAccess(client, "sm_csco_bots_admin", ADMFLAG_GENERIC, true))
		return true;

	ReplyToCommand(client, "[Боты] Управление ботами доступно только администраторам.");
	return false;
}

// ================================================================ команды
public Action Cmd_Bots(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	if (client == 0)
	{
		ShowStatus(0);
		return Plugin_Handled;
	}

	ShowMainMenu(client);
	return Plugin_Handled;
}

public Action Cmd_Add(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	char team[8] = "";
	if (args >= 1)
		GetCmdArg(1, team, sizeof(team));

	AddOneBot(client, team);
	return Plugin_Handled;
}

public Action Cmd_Kick(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	RemoveOneBot(client);
	return Plugin_Handled;
}

public Action Cmd_KickAll(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	KickAllBots(client);
	return Plugin_Handled;
}

public Action Cmd_Quota(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	if (args < 1)
	{
		ReplyToCommand(client, "[Боты] Использование: sm_botquota <0-20>");
		return Plugin_Handled;
	}

	char arg[8];
	GetCmdArg(1, arg, sizeof(arg));
	int n = StringToInt(arg);
	SetBotCount(client, n);
	return Plugin_Handled;
}

public Action Cmd_Mode(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	if (args < 1)
	{
		ReplyToCommand(client, "[Боты] Использование: sm_botmode <normal|fill>");
		return Plugin_Handled;
	}

	char arg[16];
	GetCmdArg(1, arg, sizeof(arg));

	if (StrEqual(arg, "fill", false) || StrEqual(arg, "заполнять", false))
		SetMode(client, true);
	else if (StrEqual(arg, "normal", false) || StrEqual(arg, "обычный", false))
		SetMode(client, false);
	else
		ReplyToCommand(client, "[Боты] Режим: normal или fill.");

	return Plugin_Handled;
}

public Action Cmd_Difficulty(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	if (args < 1)
	{
		ReplyToCommand(client, "[Боты] Использование: sm_botdifficulty <0-3>");
		return Plugin_Handled;
	}

	char arg[8];
	GetCmdArg(1, arg, sizeof(arg));
	SetDifficulty(client, StringToInt(arg));
	return Plugin_Handled;
}

public Action Cmd_Freeze(int client, int args)
{
	if (!CanUse(client))
		return Plugin_Handled;

	if (args < 1)
	{
		ReplyToCommand(client, "[Боты] Использование: sm_botfreeze <0|1>");
		return Plugin_Handled;
	}

	char arg[8];
	GetCmdArg(1, arg, sizeof(arg));
	SetFrozen(client, StringToInt(arg) != 0);
	return Plugin_Handled;
}

public Action Cmd_Status(int client, int args)
{
	ShowStatus(client);
	return Plugin_Handled;
}

// ================================================================ действия
void AddOneBot(int client, const char[] team)
{
	EnsureConVars();

	int bots = CountBots();
	int humans = CountHumans();

	if (bots + humans >= MaxSlots())
	{
		ReplyToCommand(client, "[Боты] Свободных слотов нет (%d/%d).", bots + humans, MaxSlots());
		return;
	}

	int count;
	if (IsFillMode())
		count = bots + humans + 1;
	else
		count = bots + 1;

	if (count < g_cvCount.IntValue)
		count = g_cvCount.IntValue;
	if (count > MaxSlots())
		count = MaxSlots();

	g_cvCount.IntValue = count;
	SyncQuotaCvars();

	AddBotCommand(team);

	char teamName[16] = "авто";
	if (StrEqual(team, "t"))
		teamName = "T";
	else if (StrEqual(team, "ct"))
		teamName = "CT";

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("ADD bot (%s) by %N -> count=%d", teamName, client, count);

	ReplyToCommand(client, "[Боты] Добавляю бота (%s).", teamName);
}

void RemoveOneBot(int client)
{
	EnsureConVars();

	if (CountBots() == 0)
	{
		ReplyToCommand(client, "[Боты] Ботов на сервере нет.");
		return;
	}

	int count = g_cvCount.IntValue;
	if (IsFillMode())
	{
		if (count > CountHumans())
			count--;
	}
	else if (count > 0)
	{
		count--;
	}

	g_cvCount.IntValue = count;
	SyncQuotaCvars();

	if (!KickOneBot())
	{
		ReplyToCommand(client, "[Боты] Не удалось убрать бота.");
		return;
	}

	ReplyToCommand(client, "[Боты] Убрал одного бота (осталось примерно %d).", CountBots());
}

void KickAllBots(int client)
{
	EnsureConVars();

	g_cvCount.IntValue = 0;
	g_cvFill.IntValue = 0;
	SyncQuotaCvars();

	ServerCommand("bot_kick");

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("KICKALL by %N", client);

	ReplyToCommand(client, "[Боты] Все боты удалены, квота 0.");
}

void SetBotCount(int client, int n)
{
	EnsureConVars();
	if (g_cvCount == null)
		return;

	if (n < 0)
		n = 0;
	if (n > MaxSlots())
		n = MaxSlots();

	g_cvCount.IntValue = n;
	StartBalance();

	if (IsFillMode())
		ReplyToCommand(client, "[Боты] Всего игроков (боты + люди): %d.", n);
	else
		ReplyToCommand(client, "[Боты] Количество ботов: %d.", n);

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("COUNT %d by %N", n, client);
}

void SetMode(int client, bool fill)
{
	EnsureConVars();
	if (g_cvFill == null)
		return;

	g_cvFill.IntValue = fill ? 1 : 0;
	StartBalance();

	if (fill)
		ReplyToCommand(client, "[Боты] Режим: заполнять. Боты занимают свободные слоты, люди их заменяют.");
	else
		ReplyToCommand(client, "[Боты] Режим: обычный. Ботов всегда столько, сколько указано.");

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("MODE %s by %N", fill ? "fill" : "normal", client);
}

void SetDifficulty(int client, int d)
{
	EnsureConVars();
	if (g_cvDifficulty == null)
		return;

	if (d < 0) d = 0;
	if (d > 3) d = 3;

	g_cvDifficulty.IntValue = d;

	ReplyToCommand(client, "[Боты] Сложность: %s. Новые боты придут с ней; уже зашедшие подтянутся к следующему раунду.", g_DiffNames[d]);

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("DIFFICULTY %d by %N", d, client);
}

void SetFrozen(int client, bool frozen)
{
	EnsureConVars();
	if (g_cvStop == null)
		return;

	g_cvStop.IntValue = frozen ? 1 : 0;

	ReplyToCommand(client, frozen ? "[Боты] Боты заморожены." : "[Боты] Боты разморожены.");

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("FREEZE %d by %N", frozen ? 1 : 0, client);
}

void ShowStatus(int client)
{
	EnsureConVars();

	int bots = CountBots();
	int humans = CountHumans();
	int count = (g_cvCount != null) ? g_cvCount.IntValue : -1;
	int diff = (g_cvDifficulty != null) ? g_cvDifficulty.IntValue : -1;
	bool frozen = (g_cvStop != null && g_cvStop.IntValue != 0);
	bool fill = IsFillMode();

	char diffName[16] = "?";
	if (diff >= 0 && diff <= 3)
		strcopy(diffName, sizeof(diffName), g_DiffNames[diff]);

	ReplyToCommand(client, "[Боты] Ботов: %d, людей: %d, всего: %d/%d.",
		bots, humans, bots + humans, MaxSlots());
	ReplyToCommand(client, "[Боты] Настройка: %d (%s), сложность: %s, заморожены: %s.",
		count, fill ? "заполнять" : "обычный", diffName, frozen ? "да" : "нет");
}

// ================================================================ меню
void ShowMainMenu(int client)
{
	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("MENU main -> %N", client);

	Menu menu = new Menu(Menu_Main);
	SetMenuTitle(menu, "Управление ботами");
	SetMenuExitButton(menu, true);

	char buf[128];

	menu.AddItem("addmenu", "Добавить бота");

	FormatEx(buf, sizeof(buf), "Убрать одного бота (сейчас %d)", CountBots());
	menu.AddItem("kickone", buf);

	if (IsFillMode())
		FormatEx(buf, sizeof(buf), "Игроков всего (боты + люди): %d", (g_cvCount != null) ? g_cvCount.IntValue : 0);
	else
		FormatEx(buf, sizeof(buf), "Количество ботов: %d", (g_cvCount != null) ? g_cvCount.IntValue : 0);
	menu.AddItem("count", buf);

	FormatEx(buf, sizeof(buf), "Режим: %s", IsFillMode() ? "Заполнять" : "Обычный");
	menu.AddItem("mode", buf);

	int diff = (g_cvDifficulty != null) ? g_cvDifficulty.IntValue : 1;
	if (diff < 0 || diff > 3) diff = 1;
	FormatEx(buf, sizeof(buf), "Сложность: %s", g_DiffNames[diff]);
	menu.AddItem("diff", buf);

	menu.AddItem("kickall", "Кикнуть всех ботов");

	bool frozen = (g_cvStop != null && g_cvStop.IntValue != 0);
	menu.AddItem("freeze", frozen ? "Разморозить ботов" : "Заморозить ботов");

	menu.AddItem("status", "Статус");
	menu.AddItem("close", "Закрыть");

	DisplayMenu(menu, client, 30);
}

public int Menu_Main(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
		return 0;

	char info[32];
	menu.GetItem(param, info, sizeof(info));

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("MENU main %s <- %N", info, client);

	if (StrEqual(info, "addmenu"))      ShowAddMenu(client);
	else if (StrEqual(info, "kickone")) { RemoveOneBot(client); ShowMainMenu(client); }
	else if (StrEqual(info, "count"))   ShowCountMenu(client);
	else if (StrEqual(info, "mode"))    ShowModeMenu(client);
	else if (StrEqual(info, "diff"))    ShowDiffMenu(client);
	else if (StrEqual(info, "kickall")) { KickAllBots(client); ShowMainMenu(client); }
	else if (StrEqual(info, "freeze"))
	{
		bool frozen = (g_cvStop != null && g_cvStop.IntValue != 0);
		SetFrozen(client, !frozen);
		ShowMainMenu(client);
	}
	else if (StrEqual(info, "status"))  { ShowStatus(client); ShowMainMenu(client); }

	return 0;
}

void ShowAddMenu(int client)
{
	Menu menu = new Menu(Menu_Add);
	SetMenuTitle(menu, "Добавить бота");
	SetMenuExitButton(menu, true);

	menu.AddItem("auto", "Авто (по балансу команд)");
	menu.AddItem("t",    "За террористов (T)");
	menu.AddItem("ct",   "За спецназ (CT)");
	menu.AddItem("back", "Назад");

	DisplayMenu(menu, client, 30);
}

public int Menu_Add(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
		return 0;

	char info[16];
	menu.GetItem(param, info, sizeof(info));

	if (StrEqual(info, "back"))
	{
		ShowMainMenu(client);
		return 0;
	}

	AddOneBot(client, info);
	ShowMainMenu(client);
	return 0;
}

void ShowCountMenu(int client)
{
	Menu menu = new Menu(Menu_Count);
	SetMenuExitButton(menu, true);

	char title[160];
	if (IsFillMode())
		FormatEx(title, sizeof(title), "Всего игроков (боты + люди): %d\nСейчас: %d ботов, %d людей",
			(g_cvCount != null) ? g_cvCount.IntValue : 0, CountBots(), CountHumans());
	else
		FormatEx(title, sizeof(title), "Количество ботов: %d\nСейчас: %d ботов, %d людей",
			(g_cvCount != null) ? g_cvCount.IntValue : 0, CountBots(), CountHumans());
	SetMenuTitle(menu, "%s", title);

	int max = MaxSlots();
	char info[8], label[8];
	for (int i = 0; i <= max; i++)
	{
		IntToString(i, info, sizeof(info));
		IntToString(i, label, sizeof(label));
		menu.AddItem(info, label);
	}
	menu.AddItem("back", "Назад");

	DisplayMenu(menu, client, 30);
}

public int Menu_Count(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
		return 0;

	char info[16];
	menu.GetItem(param, info, sizeof(info));

	if (StrEqual(info, "back"))
	{
		ShowMainMenu(client);
		return 0;
	}

	SetBotCount(client, StringToInt(info));
	ShowMainMenu(client);
	return 0;
}

void ShowModeMenu(int client)
{
	Menu menu = new Menu(Menu_Mode);
	SetMenuTitle(menu, "Режим ботов");
	SetMenuExitButton(menu, true);

	char buf[128];
	FormatEx(buf, sizeof(buf), "Обычный — всегда %d ботов", (g_cvCount != null) ? g_cvCount.IntValue : 0);
	menu.AddItem("normal", buf);

	FormatEx(buf, sizeof(buf), "Заполнять — боты занимают слоты до %d игроков", (g_cvCount != null) ? g_cvCount.IntValue : 0);
	menu.AddItem("fill", buf);

	menu.AddItem("back", "Назад");

	DisplayMenu(menu, client, 30);
}

public int Menu_Mode(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
		return 0;

	char info[16];
	menu.GetItem(param, info, sizeof(info));

	if (StrEqual(info, "back"))
	{
		ShowMainMenu(client);
		return 0;
	}

	SetMode(client, StrEqual(info, "fill"));
	ShowMainMenu(client);
	return 0;
}

void ShowDiffMenu(int client)
{
	Menu menu = new Menu(Menu_Diff);
	SetMenuTitle(menu, "Сложность ботов");
	SetMenuExitButton(menu, true);

	menu.AddItem("0", "0 — Легко");
	menu.AddItem("1", "1 — Нормально");
	menu.AddItem("2", "2 — Сложно");
	menu.AddItem("3", "3 — Эксперт");
	menu.AddItem("back", "Назад");

	DisplayMenu(menu, client, 30);
}

public int Menu_Diff(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
		return 0;

	char info[16];
	menu.GetItem(param, info, sizeof(info));

	if (StrEqual(info, "back"))
	{
		ShowMainMenu(client);
		return 0;
	}

	SetDifficulty(client, StringToInt(info));
	ShowMainMenu(client);
	return 0;
}

// ================================================================ чат
public Action OnClientSayCommand(int client, const char[] command, const char[] sArgs)
{
	if (client == 0)
		return Plugin_Continue;

	if (StrEqual(sArgs, "!bots") || StrEqual(sArgs, "!bot")
		|| StrEqual(sArgs, "!боты") || StrEqual(sArgs, "!бот"))
	{
		if (CanUse(client))
			ShowMainMenu(client);
		return Plugin_Handled;
	}

	return Plugin_Continue;
}
