#include<stdio.h>
#include<stdlib.h>
#include<time.h>
#include<windows.h>

#define ROW 9
#define COL 9

#define ROWS ROW+2
#define COLS COL+2

#define Setcount 10

void Initboard(char board[ROWS][COLS],int r,int c,char set);

void Displayboard(char board[ROWS][COLS],int r,int c);

void Setmine(char board[ROWS][COLS],int r,int c);

void Findmine(char mine[ROWS][COLS],char show[ROWS][COLS],int r,int c);

