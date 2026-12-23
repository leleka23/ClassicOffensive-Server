/*
	csco_loadout.sp
	----------------
	Выбор оружия при спавне для Classic Offensive (SourceMod 1.11).
	- основное оружие (каждый раунд)
	- пистолет (каждый раунд)
	- спец. оружие CSCO (M60, LAW, M4A1 Beta, USP Beta, рейлган, Python, щит,
	  Zeus, миномёт TF2, ...)
	- нож: стандартный CSCO, бета-нож (CS 1.0 / SOG), Spectral Shiv,
	  стандартные ножи CS:GO (CT/T), золотой нож
	- доп. функции: броня, гранаты, авто-меню, сообщение в чате

	ВАЖНО: спец. оружие создаётся напрямую с нужным defindex, поэтому в
	addons/sourcemod/configs/core.cfg должно быть:
		"FollowCSGOServerGuidelines"	"no"
*/

#include <sourcemod>
#include <sdktools>
#include <clientprefs>

#pragma newdecls required
#pragma semicolon 1

#define PLUGIN_VERSION "1.1.0"

#define TEAM_T  2
#define TEAM_CT 3

public Plugin myinfo =
{
	name        = "CSCO Loadout",
	author      = "opencode",
	description = "Выбор основного оружия, пистолета и спец. оружия CSCO при спавне",
	version     = PLUGIN_VERSION,
	url         = ""
};

enum struct Weapon
{
	char id[24];		// ключ (используется в cookie)
	char label[64];		// название в меню
	char cls[24];		// classname для прямого создания ("" = выдать по имени предмета)
	int  def;			// defindex для прямого создания
}

// ---------------------------------------------------------------- основное
Weapon g_Primary[] =
{
	{ "auto",     "Авто (AK-47 / M4A1)", "",       0 },
	{ "none",     "Без оружия",          "",       0 },
	{ "ak47",     "AK-47",               "",       0 },
	{ "m4a1",     "M4A1",                "",       0 },
	{ "galil",    "Galil AR",            "",       0 },
	{ "famas",    "FAMAS",               "",       0 },
	{ "sg552",    "SG 552",              "",       0 },
	{ "aug",      "AUG",                 "",       0 },
	{ "scout",    "SSG 08 (Scout)",      "",       0 },
	{ "sg550",    "SG 550",              "",       0 },
	{ "awp",      "AWP",                 "",       0 },
	{ "g3sg1",    "G3SG1",               "",       0 },
	{ "mp5navy",  "MP5 (CSCO)",          "",       0 },
	{ "tmp",      "TMP (CSCO)",          "",       0 },
	{ "mac10",    "MAC-10",              "",       0 },
	{ "ump45",    "UMP-45",              "",       0 },
	{ "p90",      "P90",                 "",       0 },
	{ "m3",       "M3 (CSCO)",           "",       0 },
	{ "xm1014",   "XM1014",              "",       0 },
	{ "m249",     "M249",                "",       0 }
};

// ---------------------------------------------------------------- пистолеты
Weapon g_Secondary[] =
{
	{ "auto",      "Авто (Glock / USP)", "", 0 },
	{ "none",      "Без пистолета",      "", 0 },
	{ "glock",     "Glock-18",           "", 0 },
	{ "usp",       "USP (CSCO)",         "", 0 },
	{ "p228",      "P228 (CSCO)",        "", 0 },
	{ "deagle",    "Desert Eagle",       "", 0 },
	{ "elite",     "Dual Berettas",      "", 0 },
	{ "fiveseven", "Five-SeveN",         "", 0 }
};

// ------------------------------------------------------- спец. оружие CSCO
Weapon g_Special[] =
{
	{ "none",      "Нет",                   "",              0   },
	{ "m60",       "M60 (пулемёт)",         "weapon_m249",   206 },
	{ "law",       "LAW (ракетомёт)",       "weapon_taser",  201 },
	{ "m4a1_beta", "M4A1 Beta",             "weapon_aug",    204 },
	{ "usp_beta",  "USP Beta",              "weapon_deagle", 205 },
	{ "railgun",   "Рейлган",               "weapon_deagle", 421 },
	{ "python",    "Python (револьвер)",    "weapon_p250",   417 },
	{ "conc",      "Контузионная граната",  "weapon_decoy",  413 },
	{ "snowball",  "Снежок",                "weapon_snowball", 524 },
	{ "shield",    "Баллистический щит",    "weapon_shield", 202 },
	{ "zeus",      "Zeus (мод)",            "weapon_taser",   520 },
	{ "rocket",    "Миномёт TF2 (подкидывает)", "weapon_xm1014", 401 }
};

// ---------------------------------------------------------------- ножи
// 42  - стандартный нож CSCO (модель CS 1.6)
// 404 - нож SOG (модель и анимации CS 1.0, он же «бета-нож»)
// 542 - Spectral Shiv (призрачный нож)
// 543 - стандартный нож CS:GO для CT (добавлен в scripts/items/csco/csgo.txt)
// 545 - стандартный нож CS:GO для T (добавлен в scripts/items/csco/csgo.txt)
// 544 - золотой нож (добавлен в scripts/items/csco/csgo.txt)
Weapon g_Knife[] =
{
	{ "standard", "Стандартный (CSCO)",          "weapon_knife",   42  },
	{ "beta",     "Бета-нож (CS 1.0 / SOG)",     "weapon_knife",   404 },
	{ "ghost",    "Призрачный (Spectral Shiv)",  "weapon_knife",   542 },
	{ "go_ct",    "Нож CS:GO (CT)",              "weapon_knife",   543 },
	{ "go_t",     "Нож CS:GO (T)",               "weapon_knife",   545 },
	{ "gold",     "Золотой нож",                 "weapon_knife",   544 }
};

int  g_iPrimary[MAXPLAYERS + 1];
int  g_iSecondary[MAXPLAYERS + 1];
int  g_iSpecial[MAXPLAYERS + 1];
int  g_iKnife[MAXPLAYERS + 1];
int  g_iArmor[MAXPLAYERS + 1];		// 0 нет, 1 кевлар, 2 кевлар+шлем
int  g_iNades[MAXPLAYERS + 1];		// 0 нет, 1 стандарт, 2 полный
bool g_bAutoMenu[MAXPLAYERS + 1];
bool g_bChatInfo[MAXPLAYERS + 1];
bool g_bMenuShown[MAXPLAYERS + 1];
int  g_iSpawns[MAXPLAYERS + 1];
bool g_bDirectTried;
bool g_bDirectOk;
bool g_bDirectWarned;
bool g_bCookiesLoaded[MAXPLAYERS + 1];

ConVar g_cvDebug;

Cookie g_cPrimary;
Cookie g_cSecondary;
Cookie g_cSpecial;
Cookie g_cKnife;
Cookie g_cArmor;
Cookie g_cNades;
Cookie g_cAutoMenu;
Cookie g_cChatInfo;

// ================================================================ plugin
public void OnPluginStart()
{
	LoadTranslations("common.phrases");

	RegConsoleCmd("sm_loadout", Cmd_Loadout, "Меню выбора оружия");
	RegConsoleCmd("sm_weapons", Cmd_Loadout, "Меню выбора оружия");
	RegConsoleCmd("sm_weapon",  Cmd_Loadout, "Меню выбора оружия");
	RegConsoleCmd("sm_resetloadout", Cmd_Reset, "Сбросить лоадаут");

	HookEvent("player_spawn", Event_PlayerSpawn);

	g_cvDebug = CreateConVar("sm_csco_loadout_debug", "0", "Логировать выдачу лоадаута", _, true, 0.0, true, 1.0);

	g_cPrimary   = RegClientCookie("csco_loadout_primary",   "Основное оружие",   CookieAccess_Private);
	g_cSecondary = RegClientCookie("csco_loadout_secondary", "Пистолет",          CookieAccess_Private);
	g_cSpecial   = RegClientCookie("csco_loadout_special",   "Спец. оружие CSCO", CookieAccess_Private);
	g_cKnife     = RegClientCookie("csco_loadout_knife",     "Нож",               CookieAccess_Private);
	g_cArmor     = RegClientCookie("csco_loadout_armor",     "Броня",             CookieAccess_Private);
	g_cNades     = RegClientCookie("csco_loadout_nades",     "Гранаты",           CookieAccess_Private);
	g_cAutoMenu  = RegClientCookie("csco_loadout_automenu",  "Авто-меню",         CookieAccess_Private);
	g_cChatInfo  = RegClientCookie("csco_loadout_chatinfo",  "Сообщение в чате",  CookieAccess_Private);

	LogMessage("CSCO Loadout %s запущен.", PLUGIN_VERSION);
}

public void OnMapStart()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		g_bMenuShown[i] = false;
		g_iSpawns[i] = 0;
	}

	g_bDirectTried = false;
	g_bDirectOk = false;
	g_bDirectWarned = false;
}

public void OnConfigsExecuted()
{
	if (g_cvDebug == null || !g_cvDebug.BoolValue)
		return;

	ConVar cv;
	cv = FindConVar("sv_enablebunnyhopping");
	int e = (cv != null) ? cv.IntValue : -1;
	cv = FindConVar("sv_autobunnyhopping");
	int a = (cv != null) ? cv.IntValue : -1;
	cv = FindConVar("sv_staminamax");
	int s = (cv != null) ? cv.IntValue : -1;
	LogMessage("BHOP: enablebunnyhopping=%d autobunnyhopping=%d staminamax=%d", e, a, s);
}

public void OnClientPutInServer(int client)
{
	g_iPrimary[client]   = 0;
	g_iSecondary[client] = 0;
	g_iSpecial[client]   = 0;
	g_iKnife[client]     = 0;
	g_iArmor[client]     = 1;
	g_iNades[client]     = 0;
	g_bAutoMenu[client]  = true;
	g_bChatInfo[client]  = true;
	g_bMenuShown[client] = false;
	g_iSpawns[client]    = 0;
	g_bCookiesLoaded[client] = false;
}

// Cookie могут прийти позже первого спавна, поэтому читаем их лениво:
// при спавне и при открытии меню.
void LoadCookies(int client)
{
	if (g_bCookiesLoaded[client])
		return;
	if (!AreClientCookiesCached(client))
		return;
	g_bCookiesLoaded[client] = true;

	char val[32];

	GetClientCookie(client, g_cPrimary, val, sizeof(val));
	int idx = FindWeapon(g_Primary, sizeof(g_Primary), val);
	g_iPrimary[client] = (idx >= 0) ? idx : 0;

	GetClientCookie(client, g_cSecondary, val, sizeof(val));
	idx = FindWeapon(g_Secondary, sizeof(g_Secondary), val);
	g_iSecondary[client] = (idx >= 0) ? idx : 0;

	GetClientCookie(client, g_cSpecial, val, sizeof(val));
	idx = FindWeapon(g_Special, sizeof(g_Special), val);
	g_iSpecial[client] = (idx >= 0) ? idx : 0;

	GetClientCookie(client, g_cKnife, val, sizeof(val));
	idx = FindWeapon(g_Knife, sizeof(g_Knife), val);
	g_iKnife[client] = (idx >= 0) ? idx : 0;

	GetClientCookie(client, g_cArmor, val, sizeof(val));
	g_iArmor[client] = (val[0] != '\0') ? StringToInt(val) : 1;
	if (g_iArmor[client] < 0 || g_iArmor[client] > 2)
		g_iArmor[client] = 1;

	GetClientCookie(client, g_cNades, val, sizeof(val));
	g_iNades[client] = (val[0] != '\0') ? StringToInt(val) : 0;
	if (g_iNades[client] < 0 || g_iNades[client] > 2)
		g_iNades[client] = 0;

	GetClientCookie(client, g_cAutoMenu, val, sizeof(val));
	g_bAutoMenu[client] = (StrEqual(val, "0")) ? false : true;

	GetClientCookie(client, g_cChatInfo, val, sizeof(val));
	g_bChatInfo[client] = (StrEqual(val, "0")) ? false : true;

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("COOKIES %N: primary=%s secondary=%s special=%s knife=%s armor=%d nades=%d",
			client, g_Primary[g_iPrimary[client]].id, g_Secondary[g_iSecondary[client]].id,
			g_Special[g_iSpecial[client]].id, g_Knife[g_iKnife[client]].id,
			g_iArmor[client], g_iNades[client]);
}

public void OnClientCookiesCached(int client)
{
	LoadCookies(client);
}

// ================================================================ spawn
public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client <= 0 || !IsClientInGame(client) || IsFakeClient(client))
		return;

	LoadCookies(client);

	CreateTimer(0.25, Timer_Apply, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);

	// На самом первом спавне в карте мод показывает брифинг, который перекрывает меню,
	// поэтому авто-меню открываем начиная со второго спавна, а на первом просто пишем подсказку.
	g_iSpawns[client]++;
	if (g_bAutoMenu[client] && !g_bMenuShown[client] && g_iSpawns[client] >= 2)
	{
		g_bMenuShown[client] = true;
		CreateTimer(2.0, Timer_OpenMenu, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (g_iSpawns[client] == 1 && !g_bMenuShown[client])
	{
		PrintToChat(client, "\x04[Лоадаут]\x01 Напишите \x04!menu\x01, чтобы выбрать оружие на каждый раунд.");
	}
}

public Action Timer_Apply(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsClientInGame(client) && IsPlayerAlive(client))
		ApplyLoadout(client);
	return Plugin_Stop;
}

public Action Timer_OpenMenu(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsClientInGame(client))
		ShowMainMenu(client);
	return Plugin_Stop;
}

void ApplyLoadout(int client)
{
	int team = GetClientTeam(client);
	char item[32];
	Weapon w;

	// ---- основное оружие
	StripSlot(client, 0);
	w = g_Primary[g_iPrimary[client]];
	if (StrEqual(w.id, "auto"))
		GiveItem(client, (team == TEAM_CT) ? "weapon_m4a1" : "weapon_ak47");
	else if (!StrEqual(w.id, "none"))
	{
		FormatEx(item, sizeof(item), "weapon_%s", w.id);
		GiveItem(client, item);
	}

	// ---- пистолет
	StripSlot(client, 1);
	w = g_Secondary[g_iSecondary[client]];
	if (StrEqual(w.id, "auto"))
		GiveItem(client, (team == TEAM_CT) ? "weapon_usp" : "weapon_glock");
	else if (!StrEqual(w.id, "none"))
	{
		FormatEx(item, sizeof(item), "weapon_%s", w.id);
		GiveItem(client, item);
	}

	// ---- нож
	// Все ножи выдаются напрямую по defindex. Если прямое создание недоступно
	// (core.cfg), остаётся обычный нож, чтобы игрок не остался без оружия.
	StripSlot(client, 2);
	w = g_Knife[g_iKnife[client]];
	if (!GiveDirect(client, w.cls, w.def))
		GiveItem(client, (team == TEAM_CT) ? "weapon_knife" : "weapon_knife_t");

	// ---- спец. оружие CSCO
	w = g_Special[g_iSpecial[client]];
	if (!StrEqual(w.id, "none") && strlen(w.cls) > 0)
		GiveDirect(client, w.cls, w.def);

	// ---- броня
	if (g_iArmor[client] > 0)
	{
		SetEntProp(client, Prop_Send, "m_ArmorValue", 100);
		SetEntProp(client, Prop_Send, "m_bHasHelmet", (g_iArmor[client] == 2) ? 1 : 0);
	}

	// ---- гранаты
	if (g_iNades[client] > 0)
	{
		GiveItem(client, "weapon_hegrenade");
		GiveItem(client, "weapon_flashbang");
		GiveItem(client, "weapon_smokegrenade");
		if (g_iNades[client] == 2)
			GiveItem(client, (team == TEAM_CT) ? "weapon_incgrenade" : "weapon_molotov");
	}

	// ---- сообщение в чате
	if (g_bChatInfo[client])
	{
		char prim[64], sec[64], spec[64], knife[64];
		FormatEx(prim, sizeof(prim), "%s", g_Primary[g_iPrimary[client]].label);
		FormatEx(sec, sizeof(sec), "%s", g_Secondary[g_iSecondary[client]].label);
		FormatEx(spec, sizeof(spec), "%s", g_Special[g_iSpecial[client]].label);
		FormatEx(knife, sizeof(knife), "%s", g_Knife[g_iKnife[client]].label);
		PrintToChat(client, "\x04[Лоадаут]\x01 %s \x04|\x01 %s \x04|\x01 %s \x04|\x01 %s",
			prim, sec, spec, knife);
	}

	if (g_cvDebug != null && g_cvDebug.BoolValue)
	{
		int s0 = GetPlayerWeaponSlot(client, 0);
		int s1 = GetPlayerWeaponSlot(client, 1);
		int s2 = GetPlayerWeaponSlot(client, 2);
		char c0[64] = "empty", c1[64] = "empty", c2[64] = "empty";
		if (s0 > 0) GetEdictClassname(s0, c0, sizeof(c0));
		if (s1 > 0) GetEdictClassname(s1, c1, sizeof(c1));
		if (s2 > 0) GetEdictClassname(s2, c2, sizeof(c2));
		LogMessage("APPLY %N: %s / %s / %s / %s -> slot0=%s slot1=%s slot2=%s armor=%d nades=%d",
			client,
			g_Primary[g_iPrimary[client]].label,
			g_Secondary[g_iSecondary[client]].label,
			g_Special[g_iSpecial[client]].label,
			g_Knife[g_iKnife[client]].label,
			c0, c1, c2, g_iArmor[client], g_iNades[client]);
	}
}

// ================================================================ выдача
void StripSlot(int client, int slot)
{
	int w = GetPlayerWeaponSlot(client, slot);
	if (w > 0 && IsValidEntity(w))
	{
		RemovePlayerItem(client, w);
		AcceptEntityInput(w, "Kill");
	}
}

void GiveItem(int client, const char[] item)
{
	int ent = CreateEntityByName("game_player_equip");
	if (ent == -1)
	{
		LogError("Не удалось создать game_player_equip для %s", item);
		return;
	}
	DispatchKeyValue(ent, item, "0");
	DispatchKeyValue(ent, "spawnflags", "5");
	DispatchSpawn(ent);
	AcceptEntityInput(ent, "Use", client, client);
	AcceptEntityInput(ent, "Kill");
}

bool GiveDirect(int client, const char[] cls, int def)
{
	// Защита: если в core.cfg "FollowCSGOServerGuidelines" "yes", то SetEntProp
	// на m_iItemDefinitionIndex выбрасывает исключение. Повторяющиеся исключения
	// роняют SourceMod, поэтому после первой неудачи больше не пытаемся.
	if (g_bDirectTried && !g_bDirectOk)
	{
		if (!g_bDirectWarned)
		{
			g_bDirectWarned = true;
			LogError("Спец. оружие CSCO отключено: в addons/sourcemod/configs/core.cfg "
				... "нужно \"FollowCSGOServerGuidelines\" \"no\", затем смена карты.");
		}
		return false;
	}

	int ent = CreateEntityByName(cls);
	if (ent == -1)
	{
		LogError("Не удалось создать %s (def %d)", cls, def);
		return false;
	}
	g_bDirectTried = true;
	SetEntProp(ent, Prop_Send, "m_iItemDefinitionIndex", def);
	g_bDirectOk = true;
	SetEntProp(ent, Prop_Send, "m_bInitialized", 1);
	DispatchSpawn(ent);
	EquipPlayerWeapon(client, ent);
	return true;
}

// ================================================================ команды
public Action Cmd_Loadout(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "Команда доступна только игрокам.");
		return Plugin_Handled;
	}
	ShowMainMenu(client);
	return Plugin_Handled;
}

public Action Cmd_Reset(int client, int args)
{
	if (client == 0)
		return Plugin_Handled;

	g_iPrimary[client]   = 0;
	g_iSecondary[client] = 0;
	g_iSpecial[client]   = 0;
	g_iKnife[client]     = 0;
	g_iArmor[client]     = 1;
	g_iNades[client]     = 0;
	g_bAutoMenu[client]  = true;
	g_bChatInfo[client]  = true;
	SaveCookies(client);

	PrintToChat(client, "\x04[Лоадаут]\x01 Настройки сброшены. Новый лоадаут применится в следующем раунде.");
	return Plugin_Handled;
}

public Action OnClientSayCommand(int client, const char[] command, const char[] sArgs)
{
	if (client == 0)
		return Plugin_Continue;

	if (StrEqual(sArgs, "!menu") || StrEqual(sArgs, "!loadout") || StrEqual(sArgs, "!weapon")
		|| StrEqual(sArgs, "!оружие") || StrEqual(sArgs, "!лоадаут"))
	{
		ShowMainMenu(client);
		return Plugin_Handled;
	}
	return Plugin_Continue;
}

// ================================================================ меню
void ShowMainMenu(int client)
{
	LoadCookies(client);

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("MENU: main -> %N", client);

	Menu menu = new Menu(Menu_Main);
	SetMenuTitle(menu, "Лоадаут CSCO");
	SetMenuExitButton(menu, true);

	char buf[128];
	FormatEx(buf, sizeof(buf), "Основное оружие: %s", g_Primary[g_iPrimary[client]].label);
	menu.AddItem("primary", buf);
	FormatEx(buf, sizeof(buf), "Пистолет: %s", g_Secondary[g_iSecondary[client]].label);
	menu.AddItem("secondary", buf);
	FormatEx(buf, sizeof(buf), "Спец. оружие CSCO: %s", g_Special[g_iSpecial[client]].label);
	menu.AddItem("special", buf);
	FormatEx(buf, sizeof(buf), "Нож: %s", g_Knife[g_iKnife[client]].label);
	menu.AddItem("knife", buf);
	menu.AddItem("extras", "Дополнительно");
	menu.AddItem("reset", "Сбросить лоадаут");
	menu.AddItem("close", "Закрыть");

	DisplayMenu(menu, client, 30);
}

public int Menu_Main(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));
		if (g_cvDebug != null && g_cvDebug.BoolValue)
			LogMessage("SEL main %s <- %N", info, client);
		if (StrEqual(info, "primary"))        ShowListMenu(client, 1);
		else if (StrEqual(info, "secondary")) ShowListMenu(client, 2);
		else if (StrEqual(info, "special"))   ShowListMenu(client, 3);
		else if (StrEqual(info, "knife"))     ShowListMenu(client, 4);
		else if (StrEqual(info, "extras"))    ShowExtrasMenu(client);
		else if (StrEqual(info, "reset"))
		{
			Cmd_Reset(client, 0);
			ShowMainMenu(client);
		}
	}
	return 0;
}

void ShowListMenu(int client, int list)
{
	Menu menu;
	char title[64];

	switch (list)
	{
		case 1:
		{
			menu = new Menu(Menu_Primary);
			FormatEx(title, sizeof(title), "Основное оружие");
			for (int i = 0; i < sizeof(g_Primary); i++)
			{
				char lbl[80];
				FormatEx(lbl, sizeof(lbl), "%s%s", (i == g_iPrimary[client]) ? "» " : "", g_Primary[i].label);
				menu.AddItem(g_Primary[i].id, lbl);
			}
		}
		case 2:
		{
			menu = new Menu(Menu_Secondary);
			FormatEx(title, sizeof(title), "Пистолет");
			for (int i = 0; i < sizeof(g_Secondary); i++)
			{
				char lbl[80];
				FormatEx(lbl, sizeof(lbl), "%s%s", (i == g_iSecondary[client]) ? "» " : "", g_Secondary[i].label);
				menu.AddItem(g_Secondary[i].id, lbl);
			}
		}
		case 3:
		{
			menu = new Menu(Menu_Special);
			FormatEx(title, sizeof(title), "Спец. оружие CSCO");
			for (int i = 0; i < sizeof(g_Special); i++)
			{
				char lbl[80];
				FormatEx(lbl, sizeof(lbl), "%s%s", (i == g_iSpecial[client]) ? "» " : "", g_Special[i].label);
				menu.AddItem(g_Special[i].id, lbl);
			}
		}
		default:
		{
			menu = new Menu(Menu_Knife);
			FormatEx(title, sizeof(title), "Нож");
			for (int i = 0; i < sizeof(g_Knife); i++)
			{
				char lbl[80];
				FormatEx(lbl, sizeof(lbl), "%s%s", (i == g_iKnife[client]) ? "» " : "", g_Knife[i].label);
				menu.AddItem(g_Knife[i].id, lbl);
			}
		}
	}

	if (g_cvDebug != null && g_cvDebug.BoolValue)
		LogMessage("MENU: list %d -> %N", list, client);

	SetMenuTitle(menu, "%s\nПрименится в следующем раунде", title);
	SetMenuExitBackButton(menu, true);
	DisplayMenu(menu, client, 30);
}

public int Menu_Primary(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
		ShowMainMenu(client);
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));
		int idx = FindWeapon(g_Primary, sizeof(g_Primary), info);
		if (idx >= 0)
		{
			g_iPrimary[client] = idx;
			SetClientCookie(client, g_cPrimary, info);
			if (g_cvDebug != null && g_cvDebug.BoolValue)
				LogMessage("SEL %N primary=%s", client, g_Primary[idx].id);
			PrintToChat(client, "\x04[Лоадаут]\x01 Основное оружие: \x04%s\x01 (следующий раунд)", g_Primary[idx].label);
		}
		ShowListMenu(client, 1);
	}
	return 0;
}

public int Menu_Secondary(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
		ShowMainMenu(client);
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));
		int idx = FindWeapon(g_Secondary, sizeof(g_Secondary), info);
		if (idx >= 0)
		{
			g_iSecondary[client] = idx;
			SetClientCookie(client, g_cSecondary, info);
			if (g_cvDebug != null && g_cvDebug.BoolValue)
				LogMessage("SEL %N secondary=%s", client, g_Secondary[idx].id);
			PrintToChat(client, "\x04[Лоадаут]\x01 Пистолет: \x04%s\x01 (следующий раунд)", g_Secondary[idx].label);
		}
		ShowListMenu(client, 2);
	}
	return 0;
}

public int Menu_Special(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
		ShowMainMenu(client);
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));
		int idx = FindWeapon(g_Special, sizeof(g_Special), info);
		if (idx >= 0)
		{
			g_iSpecial[client] = idx;
			SetClientCookie(client, g_cSpecial, info);
			if (g_cvDebug != null && g_cvDebug.BoolValue)
				LogMessage("SEL %N special=%s", client, g_Special[idx].id);
			PrintToChat(client, "\x04[Лоадаут]\x01 Спец. оружие: \x04%s\x01 (следующий раунд)", g_Special[idx].label);
		}
		ShowListMenu(client, 3);
	}
	return 0;
}

public int Menu_Knife(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
		ShowMainMenu(client);
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));
		int idx = FindWeapon(g_Knife, sizeof(g_Knife), info);
		if (idx >= 0)
		{
			g_iKnife[client] = idx;
			SetClientCookie(client, g_cKnife, info);
			if (g_cvDebug != null && g_cvDebug.BoolValue)
				LogMessage("SEL %N knife=%s", client, g_Knife[idx].id);
			PrintToChat(client, "\x04[Лоадаут]\x01 Нож: \x04%s\x01 (следующий раунд)", g_Knife[idx].label);
		}
		ShowListMenu(client, 4);
	}
	return 0;
}

void ShowExtrasMenu(int client)
{
	Menu menu = new Menu(Menu_Extras);
	SetMenuTitle(menu, "Дополнительно");
	SetMenuExitBackButton(menu, true);

	char buf[128];
	char armor[32];
	switch (g_iArmor[client])
	{
		case 0: strcopy(armor, sizeof(armor), "нет");
		case 1: strcopy(armor, sizeof(armor), "кевлар");
		default: strcopy(armor, sizeof(armor), "кевлар + шлем");
	}
	FormatEx(buf, sizeof(buf), "Броня: %s", armor);
	menu.AddItem("armor", buf);

	char nades[32];
	switch (g_iNades[client])
	{
		case 0: strcopy(nades, sizeof(nades), "нет");
		case 1: strcopy(nades, sizeof(nades), "HE + флешка + дым");
		default: strcopy(nades, sizeof(nades), "полный набор + молотов");
	}
	FormatEx(buf, sizeof(buf), "Гранаты: %s", nades);
	menu.AddItem("nades", buf);

	FormatEx(buf, sizeof(buf), "Авто-меню при спавне: %s", g_bAutoMenu[client] ? "вкл" : "выкл");
	menu.AddItem("automenu", buf);

	FormatEx(buf, sizeof(buf), "Сообщение в чате: %s", g_bChatInfo[client] ? "вкл" : "выкл");
	menu.AddItem("chatinfo", buf);

	menu.AddItem("back", "Назад");
	DisplayMenu(menu, client, 30);
}

public int Menu_Extras(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		ShowMainMenu(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));

		if (StrEqual(info, "armor"))
		{
			g_iArmor[client] = (g_iArmor[client] + 1) % 3;
			char v[8];
			IntToString(g_iArmor[client], v, sizeof(v));
			SetClientCookie(client, g_cArmor, v);
		}
		else if (StrEqual(info, "nades"))
		{
			g_iNades[client] = (g_iNades[client] + 1) % 3;
			char v[8];
			IntToString(g_iNades[client], v, sizeof(v));
			SetClientCookie(client, g_cNades, v);
		}
		else if (StrEqual(info, "automenu"))
		{
			g_bAutoMenu[client] = !g_bAutoMenu[client];
			SetClientCookie(client, g_cAutoMenu, g_bAutoMenu[client] ? "1" : "0");
		}
		else if (StrEqual(info, "chatinfo"))
		{
			g_bChatInfo[client] = !g_bChatInfo[client];
			SetClientCookie(client, g_cChatInfo, g_bChatInfo[client] ? "1" : "0");
		}
		else if (StrEqual(info, "back"))
		{
			ShowMainMenu(client);
			return 0;
		}

		ShowExtrasMenu(client);
	}
	return 0;
}

// ================================================================ утилиты
stock int FindWeapon(Weapon[] list, int count, const char[] id)
{
	if (id[0] == '\0')
		return -1;
	for (int i = 0; i < count; i++)
	{
		if (StrEqual(list[i].id, id))
			return i;
	}
	return -1;
}

void SaveCookies(int client)
{
	SetClientCookie(client, g_cPrimary, g_Primary[g_iPrimary[client]].id);
	SetClientCookie(client, g_cSecondary, g_Secondary[g_iSecondary[client]].id);
	SetClientCookie(client, g_cSpecial, g_Special[g_iSpecial[client]].id);
	SetClientCookie(client, g_cKnife, g_Knife[g_iKnife[client]].id);

	char v[8];
	IntToString(g_iArmor[client], v, sizeof(v));
	SetClientCookie(client, g_cArmor, v);
	IntToString(g_iNades[client], v, sizeof(v));
	SetClientCookie(client, g_cNades, v);
	SetClientCookie(client, g_cAutoMenu, g_bAutoMenu[client] ? "1" : "0");
	SetClientCookie(client, g_cChatInfo, g_bChatInfo[client] ? "1" : "0");
}
