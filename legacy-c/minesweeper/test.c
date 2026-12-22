#include<stdio.h>
#include"game.h"

void game()
{
    char mine[ROWS][COLS];
    char show[ROWS][COLS];
    //初始化棋盘
    InitBoard(mine,ROWS,COLS,'0');
    InitBoard(show,ROWS,COLS,'*');
    //打印棋盘
    DisplayBoard(show,ROW,COL);

    MineSet(mine,ROW,COL);
    //DisplayBoard(mine,ROW,COL);//实际上不能给用户看到

    FindMine(mine,show,ROW,COL);



}

void menu()
{
    printf("-----------------\n");
    printf("-----1.play------\n");
    printf("-----0.exit------\n");
    printf("-----------------\n");
}

int main()
{
    int input = 0;
    srand((unsigned int)time(NULL));
    do
    {
        menu();
        scanf("%d",&input);
        switch(input)
        {
            case 1:
                game();
                break;
            case 0:
                printf("game over\n");
                break;
            default:
            printf("Please choose again\n");
                break;
        }
    } while (input);
    
    return 0;
}